// The agent pipeline (PRD "Flow B"), run after `widget.sendMessage` commits a
// visitor message to a conversation in Agent while the agent is on:
//
//   classify → small talk reply | Decline | Handoff
//            → (On-topic) retrieve top-K chunks → streamed answer | Handoff
//
// It runs in `after()`, inside the route's maxDuration (60 s), with a hard
// deadline of DEADLINE_MS from the visitor message. The visitor is never
// left in silence: every failure ends in a Handoff.
//
// The typing bubble: the run allocates the agent message ID up front and
// publishes `message.stream` (seq 0, empty, "streaming") at once. Every run
// ends that bubble, either with `message.created` carrying the same ID or
// with `message.stream` status "discarded".
//
// Races (Takeover, Close, rapid visitor messages). While it works, the run
// checks every POLL_MS that it is still current: the conversation is in
// Agent, its latest visitor message is the one that started this run, and no
// owner or system message came after it (a Takeover, owner reply and Hand
// back between two polls leaves the state at Agent). If not, it aborts the
// model call, discards the bubble and saves nothing. So when a visitor sends
// two messages quickly, the older run stops and the newer run answers with
// the full history, which holds both messages. Saves repeat the check inside
// their transaction after locking the conversation row (a conditional update
// on state = agent), so a Takeover or a newer visitor message that commits
// first always wins; one that commits later sees the agent's message before
// it. Saved timestamps are taken after that lock and after the latest
// message, so the thread order matches the commit order.
//
// The agent switched off (or its last Ready source gone) while a
// conversation is still in Agent: the run hands off, so the visitor sees the
// Waiting notice instead of silence.
import { randomUUID } from "node:crypto";

import type { WorkspaceDb, WorkspaceTx } from "@marshal-desk/db";
import {
  conversationRoom,
  type ConversationMessage,
  type MessageClass,
  type RealtimePublisher,
  STREAM_TEXT_MAX_LENGTH,
  WAITING_NOTICE,
} from "@marshal-desk/shared";

import { MESSAGE_SELECT, toMessage } from "../messages";
import { publicationsFor, sendPublications } from "../realtime/events";
import { answer } from "./answer";
import { type Classification, classify } from "./classify";
import { type AgentConfig, readAgentConfig } from "./config";
import type { AgentModels } from "./openai";
import type { HistoryTurn } from "./prompts";
import { retrievalQuery, retrieve } from "./retrieve";
import { addUsage, NO_USAGE, type TokenUsage } from "./usage";

export type AgentTimings = {
  /** Hard deadline, from the visitor message's createdAt. */
  deadlineMs: number;
  /** How often the run checks it is still current. */
  pollMs: number;
  /** Least time between two `message.stream` events. */
  streamMs: number;
  classifyTimeoutMs: number;
  embedTimeoutMs: number;
};

export const DEFAULT_TIMINGS: AgentTimings = {
  // maxDuration is 60 s; the margin leaves time for the Handoff. Clients drop
  // a silent typing bubble after STREAM_STALE_MS
  // (lib/realtime/streaming-replies.ts), which must stay above this.
  deadlineMs: 50_000,
  pollMs: 400,
  streamMs: 100,
  classifyTimeoutMs: 6_000,
  embedTimeoutMs: 5_000,
};

export type AgentDeps = {
  /** The models for a configuration: OpenAI in the app, fakes in tests. */
  models: (config: AgentConfig) => AgentModels;
  /** Defaults to `readAgentConfig()` (env, read per run). */
  config?: () => AgentConfig;
  timings?: Partial<AgentTimings>;
  /** One JSON line per call; numbers and IDs only, never content. */
  log?: (entry: Record<string, unknown>) => void;
};

export type AgentRunInput = {
  db: WorkspaceDb;
  /** From the verified visitor JWT. */
  workspaceId: string;
  conversationId: string;
  /** The committed visitor message that starts the run. */
  visitorMessage: ConversationMessage;
  publisher: RealtimePublisher;
  /** Whether the agent is on now (switch on and a Ready source). */
  agentOn: () => Promise<boolean>;
};

export type AgentRunner = (input: AgentRunInput) => Promise<void>;

const HISTORY_MESSAGES = 20;
const HISTORY_CHARS = 8_000;

const defaultLog = (entry: Record<string, unknown>) =>
  console.log(JSON.stringify(entry));

/** Thrown inside a save transaction when the run is no longer current; rolls it back. */
class StaleRun extends Error {
  constructor() {
    super("The agent run is no longer current.");
    this.name = "StaleRun";
  }
}

/** The conversation's latest visitor message ID, or null. */
async function latestVisitorMessageId(
  tx: WorkspaceTx,
  conversationId: string,
): Promise<string | null> {
  const latest = await tx.message.findFirst({
    where: { conversationId, sender: "visitor" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  return latest?.id ?? null;
}

/**
 * No owner or system message at or after `since` (the visitor message's
 * createdAt). Catches a Takeover → owner reply → Hand back that leaves the
 * state at Agent and the visitor message the latest one. Agent messages are
 * not counted: this run's own are saved only in the transaction that checks.
 */
async function nothingNewerFromTeam(
  tx: WorkspaceTx,
  conversationId: string,
  since: string,
): Promise<boolean> {
  const newer = await tx.message.count({
    where: {
      conversationId,
      sender: { in: ["owner", "system"] },
      createdAt: { gte: new Date(since) },
    },
  });
  return newer === 0;
}

/**
 * In Agent, the latest visitor message is still `visitorMessageId`, and (when
 * `visitorCreatedAt` is given) no owner or system message came after it.
 */
export async function isRunCurrent(
  tx: WorkspaceTx,
  conversationId: string,
  visitorMessageId: string,
  visitorCreatedAt?: string,
): Promise<boolean> {
  const conversation = await tx.conversation.findUnique({
    where: { id: conversationId },
    select: { state: true },
  });
  if (conversation?.state !== "agent") return false;
  if ((await latestVisitorMessageId(tx, conversationId)) !== visitorMessageId) {
    return false;
  }
  return visitorCreatedAt === undefined
    ? true
    : nothingNewerFromTeam(tx, conversationId, visitorCreatedAt);
}

/**
 * A timestamp for rows saved now, taken after the conversation row is
 * locked: never before the latest message (another instance's clock may be
 * ahead), so the thread order follows the commit order.
 */
export async function nextMessageTime(
  tx: WorkspaceTx,
  conversationId: string,
): Promise<Date> {
  const latest = await tx.message.findFirst({
    where: { conversationId },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return new Date(Math.max(Date.now(), (latest?.createdAt.getTime() ?? 0) + 1));
}

/**
 * The conversation before the visitor message, oldest first: at most
 * HISTORY_MESSAGES messages and about HISTORY_CHARS characters. System lines
 * are left out except a Hand back, which becomes a short note.
 */
export async function loadHistory(
  tx: WorkspaceTx,
  conversationId: string,
  visitorMessage: Pick<ConversationMessage, "id" | "createdAt">,
): Promise<HistoryTurn[]> {
  const rows = await tx.message.findMany({
    where: {
      conversationId,
      createdAt: { lte: new Date(visitorMessage.createdAt) },
      id: { not: visitorMessage.id },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: HISTORY_MESSAGES,
    select: { sender: true, body: true, authorName: true, event: true },
  });
  const turns: HistoryTurn[] = [];
  let chars = 0;
  for (const row of rows) {
    let turn: HistoryTurn | null = null;
    switch (row.sender) {
      case "visitor":
        turn = { kind: "visitor", text: row.body };
        break;
      case "agent":
        turn = { kind: "agent", text: row.body };
        break;
      case "owner":
        turn = { kind: "owner", text: row.body, authorName: row.authorName };
        break;
      case "system":
        if (row.event === "handback") turn = { kind: "handback" };
        break;
    }
    if (!turn) continue;
    chars += "text" in turn ? turn.text.length : 0;
    if (chars > HISTORY_CHARS && turns.length > 0) break;
    turns.push(turn);
  }
  return turns.reverse();
}

/**
 * The agent's message as clients see it while it's written. Sends are
 * chained, so `seq` order holds; text updates are batched to one event per
 * `intervalMs`. Publish failures are logged and never stop the run.
 */
class Bubble {
  readonly messageId = randomUUID();
  /** Set once the bubble is discarded or its ID is used by a saved message. */
  ended = false;
  /** Milliseconds from the visitor message to the first non-empty text. */
  firstTextAt: number | null = null;
  private seq = 0;
  private chain: Promise<void> = Promise.resolve();
  private pending: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastSentAt = 0;

  constructor(
    private readonly publisher: RealtimePublisher,
    private readonly workspaceId: string,
    private readonly conversationId: string,
    private readonly intervalMs: number,
  ) {}

  start(): Promise<void> {
    this.send("", "streaming");
    return this.chain;
  }

  /** The full text so far; sent at most once per interval. */
  update(text: string) {
    if (this.ended) return;
    this.pending = text;
    if (this.timer) return;
    const wait = Math.max(0, this.lastSentAt + this.intervalMs - Date.now());
    this.timer = setTimeout(() => {
      this.timer = null;
      this.sendPending();
    }, wait);
  }

  /** Sends any pending text and waits for every send so far. */
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.sendPending();
    await this.chain;
  }

  /** The ID now belongs to a saved message (`message.created` replaces the bubble). */
  async settle(): Promise<void> {
    await this.flush();
    this.ended = true;
  }

  /** Removes the bubble on every client. */
  async discard(): Promise<void> {
    if (this.ended) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
    this.ended = true;
    this.send("", "discarded");
    await this.chain;
  }

  private sendPending() {
    if (this.pending === null || this.ended) return;
    const text = this.pending;
    this.pending = null;
    this.send(text, "streaming");
  }

  private send(text: string, status: "streaming" | "discarded") {
    const seq = this.seq++;
    this.lastSentAt = Date.now();
    const event = {
      type: "message.stream" as const,
      conversationId: this.conversationId,
      messageId: this.messageId,
      seq,
      text: text.slice(0, STREAM_TEXT_MAX_LENGTH),
      status,
    };
    const room = conversationRoom(this.workspaceId, this.conversationId);
    this.chain = this.chain.then(async () => {
      try {
        await this.publisher.publish("conversation", room, event);
      } catch (error) {
        const reason = error instanceof Error ? error.name : "unknown error";
        console.error(`[realtime] publish message.stream failed: ${reason}`);
      }
    });
  }
}

type RunStats = {
  classifyMs: number | null;
  embedMs: number | null;
  searchMs: number | null;
  firstTokenMs: number | null;
  tokens: TokenUsage;
};

/** A stage's failure, for the `agent.failed` log line. */
class StageError extends Error {
  constructor(
    readonly stage: string,
    readonly causeName: string,
  ) {
    super(`Agent stage ${stage} failed: ${causeName}`);
    this.name = "StageError";
  }
}

export function createAgentRunner(deps: AgentDeps): AgentRunner {
  const timings = { ...DEFAULT_TIMINGS, ...deps.timings };
  const log = deps.log ?? defaultLog;
  return (input) => runAgent(input, deps, timings, log);
}

async function runAgent(
  input: AgentRunInput,
  deps: AgentDeps,
  timings: AgentTimings,
  log: (entry: Record<string, unknown>) => void,
): Promise<void> {
  const { db, workspaceId, conversationId, visitorMessage, publisher } = input;
  const visitorAt = Date.parse(visitorMessage.createdAt);
  const sinceVisitor = () => Date.now() - visitorAt;
  const startedAt = Date.now();
  const stats: RunStats = {
    classifyMs: null,
    embedMs: null,
    searchMs: null,
    firstTokenMs: null,
    tokens: { ...NO_USAGE },
  };
  const isCurrent = () =>
    isRunCurrent(
      db,
      conversationId,
      visitorMessage.id,
      visitorMessage.createdAt,
    );

  if (!(await isCurrent())) return;
  // Off with the conversation still in Agent: hand off below, no typing.
  const agentOn = await input.agentOn();

  const bubble = new Bubble(
    publisher,
    workspaceId,
    conversationId,
    timings.streamMs,
  );
  if (agentOn) await bubble.start();
  else bubble.ended = true;

  // Stale (Takeover, Close, newer visitor message) or past the deadline:
  // both abort whatever model call is running.
  const controller = new AbortController();
  let stale = false;
  let timedOut = false;
  const deadline = setTimeout(
    () => {
      timedOut = true;
      controller.abort();
    },
    Math.max(0, visitorAt + timings.deadlineMs - Date.now()),
  );
  let stopWatching = () => {};
  const watching = new Promise<void>((resolve) => {
    stopWatching = resolve;
  });
  const watcher = (async () => {
    while (!controller.signal.aborted) {
      const tick = await Promise.race([
        new Promise<"tick">((resolve) =>
          setTimeout(() => resolve("tick"), timings.pollMs),
        ),
        watching.then(() => "stop" as const),
      ]);
      if (tick === "stop") return;
      try {
        if (!(await isCurrent())) {
          stale = true;
          controller.abort();
        }
      } catch {
        // A failed check is retried at the next tick; the save re-checks.
      }
    }
  })();

  let outcome = "unknown";
  /** The notice to show if this run hands off (from the classifier, else none). */
  let notice: string | null = null;

  const publishChange = async (
    messages: ConversationMessage[],
    stateChanged: boolean,
    state: "agent" | "waiting",
    lastActivityAt: string,
  ) => {
    const latest =
      messages.findLast((message) => message.sender !== "system") ??
      messages.at(-1);
    if (!latest) return;
    await sendPublications(
      publisher,
      publicationsFor({
        workspaceId,
        conversationId,
        messages,
        state,
        lastActivityAt,
        stateChanged,
        latestMessage: latest,
        created: false,
      }),
    );
    stats.firstTokenMs ??= sinceVisitor();
  };

  /**
   * Inside a save transaction, after the conditional update that locked the
   * conversation row: the run is still current (see `isRunCurrent`), and the
   * timestamp for the rows it saves.
   */
  const confirmCurrent = async (tx: WorkspaceTx): Promise<Date> => {
    if (
      (await latestVisitorMessageId(tx, conversationId)) !==
        visitorMessage.id ||
      !(await nothingNewerFromTeam(
        tx,
        conversationId,
        visitorMessage.createdAt,
      ))
    ) {
      throw new StaleRun();
    }
    return nextMessageTime(tx, conversationId);
  };

  /** Saves one agent reply with the bubble's ID; false when the run is stale. */
  const saveReply = async (
    body: string,
    messageClass: MessageClass,
    chunkIds: string[],
  ): Promise<boolean> => {
    await bubble.flush();
    let saved: ConversationMessage;
    try {
      saved = await db.transaction(async (tx) => {
        // Locks the row: a Takeover or a visitor message waits for this.
        const locked = await tx.conversation.updateMany({
          where: { id: conversationId, state: "agent" },
          data: { lastActivityAt: new Date() },
        });
        if (locked.count === 0) throw new StaleRun();
        const at = await confirmCurrent(tx);
        await tx.conversation.updateMany({
          where: { id: conversationId },
          data: { lastActivityAt: at },
        });
        const row = await tx.message.create({
          data: {
            id: bubble.messageId,
            workspaceId,
            conversationId,
            sender: "agent",
            body,
            messageClass,
            chunkIds,
            createdAt: at,
          },
          select: MESSAGE_SELECT,
        });
        return toMessage(row);
      });
    } catch (error) {
      if (error instanceof StaleRun) {
        stale = true;
        await bubble.discard();
        return false;
      }
      throw error;
    }
    bubble.ended = true;
    await publishChange([saved], false, "agent", saved.createdAt);
    return true;
  };

  /**
   * Handoff (Agent → Waiting), like "Talk to a human": any text already
   * shown is kept as a complete agent message, then the notice to the
   * visitor (if any), then the Waiting notice. The first agent message
   * reuses the bubble's ID; with none, the bubble is discarded.
   */
  const handOff = async (options: {
    keptText?: { body: string; chunkIds: string[] } | null;
    notice: string | null;
  }) => {
    const rows: {
      sender: "agent" | "system";
      body: string;
      messageClass?: MessageClass;
      chunkIds?: string[];
      event?: "waiting";
    }[] = [];
    if (options.keptText && !bubble.ended) {
      rows.push({
        sender: "agent",
        body: options.keptText.body,
        messageClass: "on_topic",
        chunkIds: options.keptText.chunkIds,
      });
    }
    if (options.notice) rows.push({ sender: "agent", body: options.notice });
    rows.push({ sender: "system", body: WAITING_NOTICE, event: "waiting" });

    const reuseBubble = !bubble.ended && rows[0]!.sender === "agent";
    if (reuseBubble) await bubble.flush();
    else await bubble.discard();

    let created: ConversationMessage[];
    try {
      created = await db.transaction(async (tx) => {
        // Locks the row: a Takeover or a visitor message waits for this.
        const moved = await tx.conversation.updateMany({
          where: { id: conversationId, state: "agent" },
          data: { state: "waiting", lastActivityAt: new Date() },
        });
        if (moved.count === 0) throw new StaleRun();
        const at = await confirmCurrent(tx);
        await tx.conversation.updateMany({
          where: { id: conversationId },
          data: { lastActivityAt: at },
        });
        const messages: ConversationMessage[] = [];
        for (const [index, row] of rows.entries()) {
          const message = await tx.message.create({
            data: {
              ...(index === 0 && reuseBubble ? { id: bubble.messageId } : {}),
              workspaceId,
              conversationId,
              sender: row.sender,
              body: row.body,
              event: row.event ?? null,
              messageClass: row.messageClass ?? null,
              chunkIds: row.chunkIds ?? [],
              // One millisecond apart, so the thread order never depends on IDs.
              createdAt: new Date(at.getTime() + index),
            },
            select: MESSAGE_SELECT,
          });
          messages.push(toMessage(message));
        }
        return messages;
      });
    } catch (error) {
      if (error instanceof StaleRun) {
        stale = true;
        await bubble.discard();
        outcome = "stale";
        return;
      }
      throw error;
    }
    bubble.ended = true;
    await publishChange(created, true, "waiting", created[0]!.createdAt);
  };

  /**
   * True when the run must stop here (stale: discard; deadline: throw). A
   * stage that completed anyway passes `completed`, so a deadline that fires
   * just after it doesn't throw its result away.
   */
  const checkpoint = async (
    stage: string,
    completed = false,
  ): Promise<boolean> => {
    if (stale) {
      await bubble.discard();
      outcome = "stale";
      return true;
    }
    if (timedOut && !completed) {
      throw new StageError(stage, "DeadlineExceeded");
    }
    return false;
  };

  try {
    if (!agentOn) {
      outcome = "handoff_agent_off";
      await handOff({ notice: null });
      return;
    }

    let config: AgentConfig;
    let models: AgentModels;
    try {
      config = (deps.config ?? readAgentConfig)();
      models = deps.models(config);
    } catch (error) {
      throw new StageError(
        "config",
        error instanceof Error ? error.name : "unknown",
      );
    }

    const [workspace, history] = await Promise.all([
      db.workspace.findUniqueOrThrow({
        where: { id: workspaceId },
        select: { name: true, agentName: true },
      }),
      loadHistory(db, conversationId, visitorMessage),
    ]);

    // 1. Classify.
    const classifyStart = Date.now();
    const classified = await classify({
      model: models.classifier,
      effort: config.classifierEffort,
      workspaceName: workspace.name,
      agentName: workspace.agentName,
      history,
      message: visitorMessage.body,
      abortSignal: controller.signal,
      timeoutMs: timings.classifyTimeoutMs,
    });
    stats.classifyMs = Date.now() - classifyStart;
    stats.tokens = addUsage(stats.tokens, classified.usage);
    if (classified.error && !controller.signal.aborted) {
      log({
        event: "agent.classifier_failed",
        conversationId,
        error: classified.error,
      });
    }
    if (await checkpoint("classify")) return;
    const classification: Classification = classified.classification;

    // 2. Small talk and Decline: the classifier's reply, nothing else.
    if (
      classification.messageClass === "small_talk" ||
      classification.messageClass === "off_topic"
    ) {
      outcome = classification.messageClass;
      const saved = await saveReply(
        classification.reply,
        classification.messageClass,
        [],
      );
      if (!saved) {
        outcome = "stale";
      }
      return;
    }

    notice =
      "handoffNotice" in classification ? classification.handoffNotice : null;
    if (classification.messageClass === "human_request") {
      outcome = "handoff_requested";
      await handOff({ notice });
      return;
    }

    // 3. On-topic: retrieve, with the visitor's messages since the last reply.
    let retrieved: Awaited<ReturnType<typeof retrieve>>;
    try {
      retrieved = await retrieve({
        embeddingModel: models.embedding,
        search: db.chunks.search,
        query: retrievalQuery(history, visitorMessage.body),
        threshold: config.similarityThreshold,
        topK: config.topK,
        abortSignal: controller.signal,
        embedTimeoutMs: timings.embedTimeoutMs,
      });
    } catch (error) {
      if (await checkpoint("retrieve")) return;
      throw new StageError(
        "retrieve",
        error instanceof Error ? error.name : "unknown",
      );
    }
    stats.embedMs = retrieved.embedMs;
    stats.searchMs = retrieved.searchMs;
    log({
      event: "agent.retrieval",
      conversationId,
      threshold: config.similarityThreshold,
      scores: retrieved.scores,
      kept: retrieved.chunks.length,
    });
    if (await checkpoint("retrieve")) return;
    if (retrieved.chunks.length === 0) {
      outcome = "handoff_no_chunks";
      await handOff({ notice });
      return;
    }

    // 4. Answer, streamed.
    const chunkIds = retrieved.chunks.map((chunk) => chunk.id);
    const answered = await answer({
      model: models.answer,
      effort: config.answerEffort,
      history,
      message: visitorMessage.body,
      excerpts: retrieved.chunks.map((chunk) => ({
        sourceTitle: chunk.sourceTitle,
        text: chunk.text,
      })),
      abortSignal: controller.signal,
      timeoutMs: Math.max(1_000, visitorAt + timings.deadlineMs - Date.now()),
      onText: (text) => {
        if (stats.firstTokenMs === null && text.trim()) {
          stats.firstTokenMs = sinceVisitor();
        }
        bubble.update(text);
      },
    });
    stats.tokens = addUsage(stats.tokens, answered.usage);
    // The deadline fails the run only if the answer didn't complete first.
    if (await checkpoint("answer", answered.outcome !== "failed")) return;

    switch (answered.outcome) {
      case "answer":
        outcome = "answered";
        if (!(await saveReply(answered.text, "on_topic", chunkIds))) {
          outcome = "stale";
        }
        return;
      case "handoff":
        outcome = answered.text ? "handoff_after_text" : "handoff_tool";
        await handOff({
          keptText: answered.text ? { body: answered.text, chunkIds } : null,
          notice: answered.message ?? notice,
        });
        return;
      case "empty":
        outcome = "handoff_empty";
        await handOff({ notice });
        return;
      case "failed":
        throw new StageError("answer", answered.error);
    }
  } catch (error) {
    // Never leave the visitor in silence: drop any partial text, hand off.
    const stage = error instanceof StageError ? error.stage : "pipeline";
    const name =
      error instanceof StageError
        ? error.causeName
        : error instanceof Error
          ? error.name
          : "unknown";
    log({ event: "agent.failed", conversationId, stage, error: name });
    outcome = "failed";
    try {
      await bubble.discard();
      await handOff({ notice });
    } catch (handoffError) {
      log({
        event: "agent.failed",
        conversationId,
        stage: "handoff",
        error: handoffError instanceof Error ? handoffError.name : "unknown",
      });
      await bubble.discard().catch(() => {});
    }
  } finally {
    clearTimeout(deadline);
    stopWatching();
    await watcher;
    // Whatever happened, the bubble ends.
    await bubble.discard().catch(() => {});
    log({
      event: "agent.run",
      conversationId,
      outcome,
      classifyMs: stats.classifyMs,
      embedMs: stats.embedMs,
      searchMs: stats.searchMs,
      firstTokenMs: stats.firstTokenMs,
      totalMs: Date.now() - startedAt,
      sinceVisitorMs: sinceVisitor(),
      tokens: stats.tokens,
    });
  }
}
