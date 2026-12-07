/**
 * Shared fakes for the agent tests: fake models (no OpenAI), a recording
 * publisher, a deferred-task collector, and workspace setup against the
 * Development database.
 */
import { randomUUID } from "node:crypto";

import { createWorkspaceDb } from "@marshal-desk/db";
import type {
  ConversationRoomEvent,
  MessageStreamEvent,
  WorkspaceRoomEvent,
} from "@marshal-desk/shared";
import { createRouterClient } from "@orpc/server";
import { simulateReadableStream } from "ai";
import { MockEmbeddingModelV4, MockLanguageModelV4 } from "ai/test";

import { AGENT_DEFAULTS, type AgentConfig } from "@/server/agent/config";
import { type AgentTimings, createAgentRunner } from "@/server/agent/pipeline";
import type {
  AvatarStorage,
  InitialContext,
  RealtimeParty,
  RealtimePublisher,
  Session,
} from "@/server/context";
import { router } from "@/server/router";
import { createS3KnowledgeStorage } from "@/server/storage";

export const DIMENSIONS = 1536;

/** A unit vector along axis `axis` (cosine 1 with itself, 0 with others). */
export function axis(index: number): number[] {
  const vector = new Array<number>(DIMENSIONS).fill(0);
  vector[index] = 1;
  return vector;
}

const usage = {
  inputTokens: { total: 120, noCache: 100, cacheRead: 20, cacheWrite: 0 },
  outputTokens: { total: 30, text: 25, reasoning: 5 },
};

/** A classifier that returns `output` as its JSON. */
export function fakeClassifier(output: {
  messageClass: string;
  certain: boolean;
  reply: string;
}) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify(output) }],
      finishReason: { unified: "stop", raw: undefined },
      usage,
      warnings: [],
    }),
  });
}

export const ON_TOPIC = {
  messageClass: "on_topic",
  certain: true,
  reply: "Someone from the team has been notified.",
};

type StreamPart =
  | { type: "text"; text: string }
  | { type: "handoff"; reason: string; message: string }
  | { type: "error" };

/**
 * An answer model streaming `parts`, one every `delayMs`. It stops when the
 * call is aborted, like a real connection would. `finishReason` overrides
 * the finish part's reason (for example "length" at the token cap).
 */
export function fakeAnswerModel(
  parts: StreamPart[],
  delayMs = 0,
  finishReason?: "stop" | "length" | "tool-calls",
) {
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => {
      const chunks: unknown[] = [];
      let textOpen = false;
      for (const part of parts) {
        if (part.type === "text") {
          if (!textOpen) chunks.push({ type: "text-start", id: "t" });
          textOpen = true;
          chunks.push({ type: "text-delta", id: "t", delta: part.text });
        } else if (part.type === "handoff") {
          if (textOpen) chunks.push({ type: "text-end", id: "t" });
          textOpen = false;
          chunks.push({
            type: "tool-call",
            toolCallId: "call-1",
            toolName: "handoff",
            input: JSON.stringify({
              reason: part.reason,
              message: part.message,
            }),
          });
        } else {
          chunks.push({ type: "error", error: new Error("upstream failed") });
        }
      }
      if (textOpen) chunks.push({ type: "text-end", id: "t" });
      const toolCalled = parts.some((part) => part.type === "handoff");
      chunks.push({
        type: "finish",
        finishReason: {
          unified: finishReason ?? (toolCalled ? "tool-calls" : "stop"),
          raw: undefined,
        },
        usage,
      });
      const source = simulateReadableStream({
        chunks,
        chunkDelayInMs: delayMs,
      });
      // Stop at abort, as the HTTP stream would.
      const reader = source.getReader();
      const stream = new ReadableStream({
        async pull(controller) {
          if (abortSignal?.aborted) {
            controller.error(abortSignal.reason);
            return;
          }
          const { done, value } = await reader.read();
          if (done) controller.close();
          else controller.enqueue(value);
        },
        cancel() {
          void reader.cancel();
        },
      });
      return { stream: stream as never };
    },
  });
}

/** An embedding model that embeds every value as `vector`, or throws. */
export function fakeEmbedding(vector: number[] | Error) {
  return new MockEmbeddingModelV4({
    doEmbed: async ({ values }) => {
      if (vector instanceof Error) throw vector;
      return { embeddings: values.map(() => vector), warnings: [] };
    },
  });
}

export type Sent = {
  party: RealtimeParty;
  room: string;
  event: ConversationRoomEvent | WorkspaceRoomEvent;
};

export class RecordingPublisher implements RealtimePublisher {
  sent: Sent[] = [];
  async publish(
    party: RealtimeParty,
    room: string,
    event: ConversationRoomEvent | WorkspaceRoomEvent,
  ) {
    this.sent.push({ party, room, event });
  }
  streams(): MessageStreamEvent[] {
    return this.sent.flatMap((s) =>
      s.event.type === "message.stream" ? [s.event] : [],
    );
  }
  types(): string[] {
    return this.sent.map((s) =>
      s.event.type === "message.stream"
        ? `stream:${s.event.status}`
        : s.event.type,
    );
  }
}

/** Collects deferred tasks; `flush` runs them like `after()` would. */
export class Deferred {
  tasks: Array<() => Promise<void>> = [];
  defer = (task: () => Promise<void>) => {
    this.tasks.push(task);
  };
  async flush() {
    const tasks = this.tasks.splice(0);
    for (const task of tasks) await task();
  }
  /** Starts the pending tasks without waiting for them. */
  start(): Promise<void> {
    return this.flush();
  }
}

export type FakeModels = {
  classifier: MockLanguageModelV4;
  answer: MockLanguageModelV4;
  embedding: MockEmbeddingModelV4;
};

export type Harness = {
  publisher: RecordingPublisher;
  deferred: Deferred;
  logs: Record<string, unknown>[];
  context: Omit<InitialContext, "getSession" | "request">;
};

const unusedStorage: AvatarStorage = {
  presignPut: () => Promise.reject(new Error("storage not expected")),
  head: () => Promise.reject(new Error("storage not expected")),
  readPrefix: () => Promise.reject(new Error("storage not expected")),
  delete: () => Promise.reject(new Error("storage not expected")),
  publicUrl: () => null,
};
const unconfiguredKnowledgeStorage = createS3KnowledgeStorage({});

export const FAST_TIMINGS: Partial<AgentTimings> = {
  pollMs: 25,
  streamMs: 0,
};

/** A context whose agent uses `models` (read per run, so tests can swap them). */
export function harness(
  models: () => FakeModels,
  options: {
    config?: Partial<AgentConfig>;
    timings?: Partial<AgentTimings>;
  } = {},
): Harness {
  const publisher = new RecordingPublisher();
  const deferred = new Deferred();
  const logs: Record<string, unknown>[] = [];
  return {
    publisher,
    deferred,
    logs,
    context: {
      storage: unusedStorage,
      knowledgeStorage: unconfiguredKnowledgeStorage,
      publisher,
      defer: deferred.defer,
      agent: createAgentRunner({
        models: () => models(),
        config: () => ({ ...AGENT_DEFAULTS, ...options.config }),
        timings: { ...FAST_TIMINGS, ...options.timings },
        log: (entry) => logs.push(entry),
      }),
    },
  };
}

export function widgetClient(h: Harness, token?: string) {
  const headers: Record<string, string> = { "user-agent": "Vitest" };
  if (token) headers["authorization"] = `Bearer ${token}`;
  return createRouterClient(router, {
    context: {
      ...h.context,
      getSession: () => Promise.reject(new Error("owner session not expected")),
      request: new Request("http://localhost:3000/api/rpc", { headers }),
    },
  }).widget;
}

export function ownerClient(owner: Session, h?: Harness) {
  const publisher = new RecordingPublisher();
  const deferred = new Deferred();
  return createRouterClient(router, {
    context: {
      storage: unusedStorage,
      knowledgeStorage: unconfiguredKnowledgeStorage,
      publisher: h?.publisher ?? publisher,
      defer: h?.deferred.defer ?? deferred.defer,
      getSession: async () => owner,
    },
  });
}

export type TestWorkspace = {
  id: string;
  widgetKey: string;
  owner: Session;
  agentName: string;
};

export function ownerSession(prefix: string, label: string): Session {
  return {
    user: {
      id: `${prefix}-${label}`,
      name: `Sam ${label} Rivera`,
      email: `${prefix}-${label}@example.test`,
      emailVerified: true,
    },
  };
}

export async function onboardWorkspace(
  prefix: string,
  label: string,
  created: Set<string>,
): Promise<TestWorkspace> {
  const owner = ownerSession(prefix, label);
  const client = ownerClient(owner);
  const workspace = await client.onboarding.createWorkspace({
    name: `Agent ${label}`,
  });
  created.add(workspace.id);
  const settings = await client.dashboard.settings.get();
  return {
    id: workspace.id,
    widgetKey: settings.widgetKey,
    owner,
    agentName: settings.agentName,
  };
}

/** A Ready text source with chunks embedded as the given vectors. */
export async function addReadySource(
  workspaceId: string,
  title: string,
  chunks: { text: string; embedding: number[] }[],
) {
  const db = createWorkspaceDb(workspaceId);
  const source = await db.knowledgeSource.create({
    data: {
      workspaceId,
      type: "text",
      title,
      objectKey: `knowledge/${workspaceId}/${randomUUID()}.txt`,
      size: 10,
      status: "ready",
    },
    select: { id: true },
  });
  await db.chunks.replaceForSource({
    sourceId: source.id,
    chunks: chunks.map((chunk, ordinal) => ({ ordinal, ...chunk })),
  });
  const ids = await db.chunk.findMany({
    where: { sourceId: source.id },
    orderBy: { ordinal: "asc" },
    select: { id: true },
  });
  return { sourceId: source.id, chunkIds: ids.map((row) => row.id) };
}

export async function deleteWorkspaces(created: Set<string>) {
  for (const id of created) {
    await createWorkspaceDb(id).workspace.deleteMany({});
  }
}

/** Waits until `check` is true (polling), or fails after `timeoutMs`. */
export async function waitFor(check: () => boolean, timeoutMs = 10_000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error("waitFor timed out");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
