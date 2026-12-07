/**
 * Realtime on the Next.js side (ADR 0007), against the real Development
 * database as the app role:
 * - `dashboard.realtime.ticket`: owner room tickets, workspace isolation.
 * - Publish after commit: what widget and inbox mutations send to which
 *   room, in which order, and only once the transaction has committed.
 * - The HTTP publisher against a fake fetch.
 *
 * Contexts carry a recording publisher and a `defer` that collects tasks,
 * so a test can check that nothing is sent until the deferred task runs.
 * afterAll deletes every workspace created here (visitors, conversations
 * and messages go with it through ON DELETE CASCADE).
 */
import { randomUUID } from "node:crypto";

import { createWorkspaceDb } from "@marshal-desk/db";
import {
  REALTIME_AUDIENCE,
  WAITING_NOTICE,
  type ConversationRoomEvent,
  type WorkspaceRoomEvent,
} from "@marshal-desk/shared";
import { createRouterClient, ORPCError } from "@orpc/server";
import { jwtVerify } from "jose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type {
  AvatarStorage,
  InitialContext,
  RealtimeParty,
  RealtimePublisher,
  Session,
} from "@/server/context";
import { createHttpPublisher } from "@/server/realtime/publish";
import { router } from "@/server/router";
import { createS3KnowledgeStorage } from "@/server/storage";

/** Knowledge storage is not used here; any bucket call fails as unconfigured. */
const unconfiguredKnowledgeStorage = createS3KnowledgeStorage({});

const runId = randomUUID().slice(0, 8);
const createdWorkspaceIds = new Set<string>();

const unusedStorage: AvatarStorage = {
  presignPut: () => Promise.reject(new Error("storage not expected")),
  head: () => Promise.reject(new Error("storage not expected")),
  readPrefix: () => Promise.reject(new Error("storage not expected")),
  delete: () => Promise.reject(new Error("storage not expected")),
  publicUrl: () => null,
};

// ---------------------------------------------------------------------------
// Realtime fakes

type Sent = {
  party: RealtimeParty;
  room: string;
  event: ConversationRoomEvent | WorkspaceRoomEvent;
};

/** Records publishes; `fail` makes every publish throw after recording. */
class RecordingPublisher implements RealtimePublisher {
  sent: Sent[] = [];
  fail = false;
  async publish(
    party: RealtimeParty,
    room: string,
    event: ConversationRoomEvent | WorkspaceRoomEvent,
  ) {
    this.sent.push({ party, room, event });
    if (this.fail) throw new Error("Worker down");
  }
}

/** Collects deferred tasks; `flush` runs them like `after()` would. */
class Deferred {
  tasks: Array<() => Promise<void>> = [];
  defer = (task: () => Promise<void>) => {
    this.tasks.push(task);
  };
  async flush() {
    const tasks = this.tasks.splice(0);
    for (const task of tasks) await task();
  }
}

type Realtime = { publisher: RecordingPublisher; deferred: Deferred };

function newRealtime(): Realtime {
  return { publisher: new RecordingPublisher(), deferred: new Deferred() };
}

function realtimeContext(realtime: Realtime) {
  return {
    publisher: realtime.publisher,
    defer: realtime.deferred.defer,
  };
}

// ---------------------------------------------------------------------------
// Helpers

function session(label: string, emailVerified = true): Session {
  return {
    user: {
      id: `realtime-test-${runId}-${label}`,
      name: `Sam ${label} Rivera`,
      email: `realtime-${label}-${runId}@example.test`,
      emailVerified,
    },
  };
}

function ownerClient(current: Session | null, realtime = newRealtime()) {
  const context: InitialContext = {
    getSession: async () => current,
    storage: unusedStorage,
    knowledgeStorage: unconfiguredKnowledgeStorage,
    ...realtimeContext(realtime),
  };
  return createRouterClient(router, { context });
}

function widgetClient(token: string | undefined, realtime = newRealtime()) {
  const headers: Record<string, string> = { "user-agent": "Vitest" };
  if (token) headers["authorization"] = `Bearer ${token}`;
  const context: InitialContext = {
    getSession: () => Promise.reject(new Error("owner session not expected")),
    storage: unusedStorage,
    knowledgeStorage: unconfiguredKnowledgeStorage,
    ...realtimeContext(realtime),
    request: new Request("http://localhost:3000/api/rpc", { headers }),
  };
  return createRouterClient(router, { context }).widget;
}

type Workspace = { id: string; widgetKey: string; owner: Session };

async function onboard(label: string): Promise<Workspace> {
  const owner = session(label);
  const client = ownerClient(owner);
  const workspace = await client.onboarding.createWorkspace({
    name: `Realtime ${label}`,
  });
  createdWorkspaceIds.add(workspace.id);
  const settings = await client.dashboard.settings.get();
  return { id: workspace.id, widgetKey: settings.widgetKey, owner };
}

/** A visitor with an open (Waiting) conversation started from the widget. */
async function startConversation(workspace: Workspace, realtime?: Realtime) {
  const visitor = await widgetClient(undefined).session({
    widgetKey: workspace.widgetKey,
    hostOrigin: "http://localhost:5555",
  });
  const sent = await widgetClient(visitor.token, realtime).sendMessage({
    body: "Where is my order?",
  });
  return { visitor, sent, conversationId: sent.conversation!.id };
}

async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ORPCError);
  expect((error as ORPCError<string, unknown>).code).toBe(code);
}

function loose<T>(fn: (input: T) => Promise<unknown>) {
  return fn as unknown as (input: unknown) => Promise<unknown>;
}

const ticketKey = () =>
  new TextEncoder().encode(process.env["REALTIME_TICKET_SECRET"]!);

const types = (sent: Sent[]) => sent.map((s) => `${s.party}:${s.event.type}`);

// ---------------------------------------------------------------------------

let a: Workspace;
let b: Workspace;

beforeAll(async () => {
  if (!process.env["REALTIME_TICKET_SECRET"]) {
    throw new Error("REALTIME_TICKET_SECRET is not set in apps/web/.env.local");
  }
  [a, b] = await Promise.all([onboard("a"), onboard("b")]);
});

afterAll(async () => {
  for (const id of createdWorkspaceIds) {
    await createWorkspaceDb(id).workspace.deleteMany({});
  }
});

describe("dashboard.realtime.ticket", () => {
  it("mints a workspace ticket for the owner's own workspace", async () => {
    const before = Math.floor(Date.now() / 1000);
    const ticket = await ownerClient(a.owner).dashboard.realtime.ticket({});
    expect(ticket.party).toBe("workspace");
    expect(ticket.room).toBe(a.id);

    const { payload, protectedHeader } = await jwtVerify(
      ticket.token,
      ticketKey(),
      { audience: REALTIME_AUDIENCE, algorithms: ["HS256"] },
    );
    expect(protectedHeader.alg).toBe("HS256");
    expect(payload.sub).toBe(a.owner.user.id);
    expect(payload["wid"]).toBe(a.id);
    expect(payload["role"]).toBe("owner");
    const iat = payload.iat!;
    expect(iat).toBeGreaterThanOrEqual(before);
    expect(payload.exp! - iat).toBe(60);
    expect((payload["sexp"] as number) - iat).toBe(5 * 60);
    expect(payload["cid"]).toBeUndefined();
    expect(ticket.expiresAt).toBe(new Date(payload.exp! * 1000).toISOString());
  });

  it("mints a conversation ticket for a conversation of the workspace", async () => {
    const { conversationId } = await startConversation(a);
    const ticket = await ownerClient(a.owner).dashboard.realtime.ticket({
      conversationId,
    });
    expect(ticket.party).toBe("conversation");
    expect(ticket.room).toBe(`${a.id}.${conversationId}`);
    const { payload } = await jwtVerify(ticket.token, ticketKey(), {
      audience: REALTIME_AUDIENCE,
    });
    expect(payload["wid"]).toBe(a.id);
    expect(payload["cid"]).toBe(conversationId);
  });

  it("refuses another workspace's conversation like a missing one", async () => {
    const { conversationId } = await startConversation(b);
    const tickets = ownerClient(a.owner).dashboard.realtime;
    await expectCode(
      tickets.ticket({ conversationId }),
      "CONVERSATION_NOT_FOUND",
    );
    await expectCode(
      tickets.ticket({ conversationId: randomUUID() }),
      "CONVERSATION_NOT_FOUND",
    );
  });

  it("ignores a smuggled workspaceId", async () => {
    const ticket = await loose(ownerClient(a.owner).dashboard.realtime.ticket)({
      workspaceId: b.id,
    });
    const { payload } = await jwtVerify(
      (ticket as { token: string }).token,
      ticketKey(),
      { audience: REALTIME_AUDIENCE },
    );
    expect(payload["wid"]).toBe(a.id);
    expect((ticket as { room: string }).room).toBe(a.id);
  });

  it("requires a signed-in, verified owner", async () => {
    await expectCode(
      ownerClient(null).dashboard.realtime.ticket({}),
      "UNAUTHORIZED",
    );
    await expectCode(
      ownerClient(session("unverified", false)).dashboard.realtime.ticket({}),
      "EMAIL_NOT_VERIFIED",
    );
  });
});

describe("publish after commit", () => {
  it("widget.sendMessage publishes the new conversation's messages, then the inbox activity", async () => {
    const realtime = newRealtime();
    const { sent, conversationId } = await startConversation(a, realtime);

    // Deferred: nothing is sent until the response is done.
    expect(realtime.publisher.sent).toEqual([]);
    expect(realtime.deferred.tasks).toHaveLength(1);
    await realtime.deferred.flush();

    const published = realtime.publisher.sent;
    const room = `${a.id}.${conversationId}`;
    expect(types(published)).toEqual([
      "conversation:message.created",
      "conversation:message.created",
      "conversation:message.created",
      "workspace:conversation.activity",
    ]);
    expect(published.slice(0, 3).every((s) => s.room === room)).toBe(true);
    expect(
      published
        .slice(0, 3)
        .map((s) =>
          s.event.type === "message.created" ? s.event.message : null,
        ),
    ).toEqual(sent.messages);
    expect(sent.messages.map((m) => m.sender)).toEqual([
      "agent",
      "visitor",
      "system",
    ]);
    expect(sent.messages[2]!.body).toBe(WAITING_NOTICE);

    const activity = published[3]!;
    expect(activity.room).toBe(a.id);
    expect(activity.event).toEqual({
      type: "conversation.activity",
      conversationId,
      state: "waiting",
      lastActivityAt: sent.messages[0]!.createdAt,
      latestMessage: sent.messages[1],
      created: true,
    });
  });

  it("a follow-up visitor message publishes one message and created: false", async () => {
    const { sent, conversationId } = await startConversation(a);
    const realtime = newRealtime();
    const next = await widgetClient(sent.session!.token, realtime).sendMessage({
      body: "Any news?",
    });
    await realtime.deferred.flush();
    const published = realtime.publisher.sent;
    expect(types(published)).toEqual([
      "conversation:message.created",
      "workspace:conversation.activity",
    ]);
    const message = next.messages.at(-1)!;
    expect(published[0]!.event).toEqual({
      type: "message.created",
      conversationId,
      message,
    });
    expect(published[1]!.event).toMatchObject({
      latestMessage: message,
      created: false,
      state: "waiting",
    });
  });

  it("reply in Waiting publishes the takeover line, the reply, the state and the activity", async () => {
    const { conversationId } = await startConversation(a);
    const realtime = newRealtime();
    const detail = await ownerClient(
      a.owner,
      realtime,
    ).dashboard.conversations.reply({ id: conversationId, body: "On it!" });
    expect(realtime.publisher.sent).toEqual([]);
    await realtime.deferred.flush();

    const published = realtime.publisher.sent;
    const room = `${a.id}.${conversationId}`;
    expect(published.map((s) => [s.party, s.room, s.event.type])).toEqual([
      ["conversation", room, "message.created"],
      ["conversation", room, "message.created"],
      ["conversation", room, "conversation.state"],
      ["workspace", a.id, "conversation.activity"],
    ]);
    const [takeover, reply] = detail.messages.slice(-2);
    expect(takeover!.event).toBe("takeover");
    expect(published[0]!.event).toMatchObject({ message: takeover });
    expect(published[1]!.event).toMatchObject({ message: reply });
    expect(published[2]!.event).toEqual({
      type: "conversation.state",
      conversationId,
      state: "human",
      updatedAt: detail.lastActivityAt,
    });
    expect(published[3]!.event).toEqual({
      type: "conversation.activity",
      conversationId,
      state: "human",
      lastActivityAt: detail.lastActivityAt,
      latestMessage: reply,
      created: false,
    });

    // A second reply in Human changes no state.
    const again = newRealtime();
    await ownerClient(a.owner, again).dashboard.conversations.reply({
      id: conversationId,
      body: "Shipped today.",
    });
    await again.deferred.flush();
    expect(types(again.publisher.sent)).toEqual([
      "conversation:message.created",
      "workspace:conversation.activity",
    ]);
  });

  it("takeOver and close publish the system line, the state and the activity", async () => {
    const { conversationId } = await startConversation(a);
    const room = `${a.id}.${conversationId}`;

    const taking = newRealtime();
    const taken = await ownerClient(
      a.owner,
      taking,
    ).dashboard.conversations.takeOver({ id: conversationId });
    await taking.deferred.flush();
    const line = taken.messages.at(-1)!;
    expect(taking.publisher.sent).toEqual([
      {
        party: "conversation",
        room,
        event: { type: "message.created", conversationId, message: line },
      },
      {
        party: "conversation",
        room,
        event: {
          type: "conversation.state",
          conversationId,
          state: "human",
          updatedAt: taken.lastActivityAt,
        },
      },
      {
        party: "workspace",
        room: a.id,
        event: {
          type: "conversation.activity",
          conversationId,
          state: "human",
          lastActivityAt: taken.lastActivityAt,
          latestMessage: line,
          created: false,
        },
      },
    ]);

    const closing = newRealtime();
    const closed = await ownerClient(
      a.owner,
      closing,
    ).dashboard.conversations.close({ id: conversationId });
    await closing.deferred.flush();
    const closedLine = closed.messages.at(-1)!;
    expect(closedLine.event).toBe("closed");
    expect(closing.publisher.sent.map((s) => [s.room, s.event])).toEqual([
      [room, { type: "message.created", conversationId, message: closedLine }],
      [
        room,
        {
          type: "conversation.state",
          conversationId,
          state: "closed",
          updatedAt: closed.lastActivityAt,
        },
      ],
      [
        a.id,
        {
          type: "conversation.activity",
          conversationId,
          state: "closed",
          lastActivityAt: closed.lastActivityAt,
          latestMessage: closedLine,
          created: false,
        },
      ],
    ]);
  });

  it("a failing mutation publishes nothing", async () => {
    const { conversationId } = await startConversation(a);
    const realtime = newRealtime();
    const owner = ownerClient(a.owner, realtime).dashboard.conversations;
    await owner.close({ id: conversationId });
    await realtime.deferred.flush();
    realtime.publisher.sent = [];

    // Closed → takeOver is invalid: rolled back, nothing scheduled.
    await expectCode(owner.takeOver({ id: conversationId }), "INVALID_STATE");
    // Another workspace's conversation: not found, nothing scheduled.
    const other = await startConversation(b);
    await expectCode(
      owner.reply({ id: other.conversationId, body: "Hi" }),
      "CONVERSATION_NOT_FOUND",
    );
    // requestHuman with the agent off is invalid.
    const visitor = await startConversation(a);
    await expectCode(
      widgetClient(visitor.sent.session!.token, realtime).requestHuman(),
      "INVALID_STATE",
    );

    expect(realtime.deferred.tasks).toEqual([]);
    expect(realtime.publisher.sent).toEqual([]);
  });

  it("a throwing publisher fails neither the mutation nor the later publishes", async () => {
    const { conversationId } = await startConversation(a);
    const realtime = newRealtime();
    realtime.publisher.fail = true;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const detail = await ownerClient(
        a.owner,
        realtime,
      ).dashboard.conversations.takeOver({ id: conversationId });
      expect(detail.state).toBe("human");
      await expect(realtime.deferred.flush()).resolves.toBeUndefined();
      // Every event is still attempted, in order.
      expect(types(realtime.publisher.sent)).toEqual([
        "conversation:message.created",
        "conversation:conversation.state",
        "workspace:conversation.activity",
      ]);
      expect(error).toHaveBeenCalledTimes(3);
      for (const [line] of error.mock.calls) {
        expect(String(line)).not.toContain(
          process.env["REALTIME_PUBLISH_SECRET"] ?? "\u0000",
        );
      }
    } finally {
      error.mockRestore();
    }
  });

  it("a throwing defer doesn't fail the mutation", async () => {
    const { conversationId } = await startConversation(a);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const context: InitialContext = {
        getSession: async () => a.owner,
        storage: unusedStorage,
        knowledgeStorage: unconfiguredKnowledgeStorage,
        publisher: new RecordingPublisher(),
        defer: () => {
          throw new Error("after() outside a request scope");
        },
      };
      const detail = await createRouterClient(router, {
        context,
      }).dashboard.conversations.takeOver({ id: conversationId });
      expect(detail.state).toBe("human");
    } finally {
      error.mockRestore();
    }
  });
});

describe("HTTP publisher", () => {
  const SECRET = "s".repeat(40);
  const WID = "11111111-1111-4111-8111-111111111111";
  const CID = "22222222-2222-4222-8222-222222222222";
  const MID = "33333333-3333-4333-8333-333333333333";
  const message = {
    id: MID,
    conversationId: CID,
    sender: "visitor" as const,
    body: "Hello",
    createdAt: "2026-12-04T10:00:00.000Z",
    authorName: null,
    event: null,
    chunkCount: 0,
  };
  const messageEvent: ConversationRoomEvent = {
    type: "message.created",
    conversationId: CID,
    message,
  };

  function fakeFetch(response: () => Promise<Response> | Response) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = (async (
      url: string | URL | Request,
      init?: RequestInit,
    ) => {
      calls.push({ url: String(url), init: init ?? {} });
      return response();
    }) as typeof fetch;
    return { calls, fetchImpl };
  }

  it("POSTs the event to the room's party URL with the publish secret", async () => {
    const { calls, fetchImpl } = fakeFetch(
      () => new Response(null, { status: 202 }),
    );
    const logs: string[] = [];
    const publisher = createHttpPublisher({
      url: "http://localhost:8787/",
      secret: SECRET,
      fetch: fetchImpl,
      logError: (line) => logs.push(line),
    });
    await publisher.publish("conversation", `${WID}.${CID}`, messageEvent);
    await publisher.publish("workspace", WID, {
      type: "conversation.activity",
      conversationId: CID,
      state: "waiting",
      lastActivityAt: message.createdAt,
      latestMessage: message,
      created: true,
    });

    expect(logs).toEqual([]);
    expect(calls.map((c) => c.url)).toEqual([
      `http://localhost:8787/parties/conversation/${WID}.${CID}`,
      `http://localhost:8787/parties/workspace/${WID}`,
    ]);
    const [first] = calls;
    expect(first!.init.method).toBe("POST");
    expect(first!.init.headers).toEqual({
      Authorization: `Bearer ${SECRET}`,
      "Content-Type": "application/json",
    });
    expect(JSON.parse(first!.init.body as string)).toEqual(messageEvent);
    expect(first!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("refuses a malformed event or room without sending", async () => {
    const { calls, fetchImpl } = fakeFetch(() => new Response(null));
    const logs: string[] = [];
    const publisher = createHttpPublisher({
      url: "http://localhost:8787",
      secret: SECRET,
      fetch: fetchImpl,
      logError: (line) => logs.push(line),
    });
    await publisher.publish("conversation", `${WID}.${CID}`, {
      ...messageEvent,
      conversationId: "not-a-uuid",
    });
    // A workspace event sent to a conversation room is the wrong schema.
    await publisher.publish("conversation", `${WID}.${CID}`, {
      type: "conversation.activity",
      conversationId: CID,
      state: "waiting",
      lastActivityAt: message.createdAt,
      latestMessage: message,
      created: false,
    } as unknown as ConversationRoomEvent);
    await publisher.publish(
      "workspace",
      `${WID}.${CID}`,
      messageEvent as never,
    );
    expect(calls).toEqual([]);
    expect(logs).toHaveLength(3);
  });

  it("swallows HTTP errors, network errors and timeouts with one log line each", async () => {
    const logs: string[] = [];
    const answers: Array<() => Promise<Response>> = [
      async () => new Response("secret body", { status: 401 }),
      async () => {
        throw new TypeError("fetch failed");
      },
      () =>
        new Promise((_resolve, reject) =>
          setTimeout(
            () => reject(new DOMException("timed out", "TimeoutError")),
            5,
          ),
        ),
    ];
    let index = 0;
    const { fetchImpl } = fakeFetch(() => answers[index++]!());
    const publisher = createHttpPublisher({
      url: "http://localhost:8787",
      secret: SECRET,
      fetch: fetchImpl,
      timeoutMs: 10,
      logError: (line) => logs.push(line),
    });
    for (let i = 0; i < answers.length; i++) {
      await expect(
        publisher.publish("conversation", `${WID}.${CID}`, messageEvent),
      ).resolves.toBeUndefined();
    }
    expect(logs).toHaveLength(3);
    expect(logs[0]).toContain("HTTP 401");
    expect(logs[1]).toContain("TypeError");
    expect(logs[2]).toContain("TimeoutError");
    for (const line of logs) {
      expect(line).not.toContain(SECRET);
      expect(line).not.toContain("secret body");
      expect(line).not.toContain("Hello");
    }
  });

  it("times out a hanging Worker", async () => {
    const logs: string[] = [];
    const fetchImpl = ((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(init.signal!.reason),
        );
      })) as unknown as typeof fetch;
    const publisher = createHttpPublisher({
      url: "http://localhost:8787",
      secret: SECRET,
      fetch: fetchImpl,
      timeoutMs: 20,
      logError: (line) => logs.push(line),
    });
    await publisher.publish("conversation", `${WID}.${CID}`, messageEvent);
    expect(logs).toEqual([expect.stringContaining("TimeoutError")]);
  });
});
