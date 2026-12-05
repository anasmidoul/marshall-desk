/**
 * The dashboard inbox (`dashboard.conversations.*`), against the real
 * Development database as the app role: workspace isolation, ordering, the
 * unread logic and the owner's state moves (reply, take over, close).
 *
 * Sessions are injected through the oRPC context like the other isolation
 * tests. Visitors, conversations and messages are seeded directly with the
 * workspace-scoped client (the widget procedures have their own tests).
 * afterAll deletes every workspace created here; its visitors, conversations
 * and messages go with it through ON DELETE CASCADE.
 */
import { randomUUID } from "node:crypto";

import { createWorkspaceDb } from "@marshal-desk/db";
import type { ConversationState } from "@marshal-desk/shared";
import { createRouterClient, ORPCError } from "@orpc/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { AvatarStorage, InitialContext, Session } from "@/server/context";
import { disabledPublisher } from "@/server/realtime/publish";
import { router } from "@/server/router";
import { createS3KnowledgeStorage } from "@/server/storage";

/** Knowledge storage is not used here; any bucket call fails as unconfigured. */
const unconfiguredKnowledgeStorage = createS3KnowledgeStorage({});

const runId = randomUUID().slice(0, 8);
const createdWorkspaceIds = new Set<string>();

/** The inbox never touches storage; any call is a test failure. */
const unusedStorage: AvatarStorage = {
  presignPut: () => Promise.reject(new Error("storage not expected")),
  head: () => Promise.reject(new Error("storage not expected")),
  readPrefix: () => Promise.reject(new Error("storage not expected")),
  delete: () => Promise.reject(new Error("storage not expected")),
  publicUrl: () => null,
};

function session(label: string): Session {
  return {
    user: {
      id: `inbox-test-${runId}-${label}`,
      name: `Sam ${label} Rivera`,
      email: `inbox-${label}-${runId}@example.test`,
      emailVerified: true,
    },
  };
}

function clientFor(current: Session | null) {
  const context: InitialContext = {
    getSession: async () => current,
    storage: unusedStorage,
    knowledgeStorage: unconfiguredKnowledgeStorage,
    publisher: disabledPublisher,
    defer: () => {},
  };
  return createRouterClient(router, { context });
}

async function onboard(label: string) {
  const workspace = await clientFor(session(label)).onboarding.createWorkspace({
    name: `Inbox ${label}`,
  });
  createdWorkspaceIds.add(workspace.id);
  return workspace;
}

async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ORPCError);
  expect((error as ORPCError<string, unknown>).code).toBe(code);
}

/** Calls a procedure with input its type wouldn't allow (smuggled fields). */
function loose<T>(fn: (input: T) => Promise<unknown>) {
  return fn as unknown as (input: unknown) => Promise<unknown>;
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

type Seed = {
  state: ConversationState;
  city?: string | null;
  lastActivityAt?: Date;
  lastVisitorMessageAt?: Date | null;
  ownerReadAt?: Date | null;
  /** Oldest first; each a minute after the previous, ending at lastActivityAt. */
  messages?: Array<{
    sender: "visitor" | "agent" | "system";
    body: string;
    event?: "waiting";
  }>;
};

/** One visitor with one conversation (at most one open per visitor). */
async function seedConversation(workspaceId: string, seed: Seed) {
  const db = createWorkspaceDb(workspaceId);
  const visitor = await db.visitor.create({
    data: {
      workspaceId,
      keyHash: randomUUID(),
      city: seed.city === undefined ? "Lyon" : seed.city,
      country: seed.city === null ? null : "France",
      timezone: "Europe/Paris",
      language: "fr-FR",
      browser: "Firefox",
      os: "macOS",
      pageUrl: "https://example.test/pricing",
      referrer: null,
    },
  });
  const lastActivityAt = seed.lastActivityAt ?? new Date();
  const conversation = await db.conversation.create({
    data: {
      workspaceId,
      visitorId: visitor.id,
      state: seed.state,
      createdAt: minutesAgo(120),
      lastActivityAt,
      closedAt: seed.state === "closed" ? lastActivityAt : null,
      lastVisitorMessageAt: seed.lastVisitorMessageAt ?? null,
      ownerReadAt: seed.ownerReadAt ?? null,
    },
  });
  const messages = seed.messages ?? [{ sender: "visitor", body: "Hello" }];
  await db.message.createMany({
    data: messages.map((message, index) => ({
      workspaceId,
      conversationId: conversation.id,
      sender: message.sender,
      body: message.body,
      event: message.event ?? null,
      createdAt: new Date(
        lastActivityAt.getTime() - (messages.length - 1 - index) * 60_000,
      ),
    })),
  });
  return conversation.id;
}

/** B's conversation row and messages, straight from the database. */
async function snapshot(workspaceId: string, id: string) {
  const db = createWorkspaceDb(workspaceId);
  const [conversation, messages] = await Promise.all([
    db.conversation.findUnique({ where: { id } }),
    db.message.findMany({ where: { conversationId: id } }),
  ]);
  return { conversation, messageCount: messages.length };
}

afterAll(async () => {
  for (const id of createdWorkspaceIds) {
    await createWorkspaceDb(id).workspace.deleteMany({});
  }
});

describe("workspace isolation", () => {
  let workspaceA: { id: string };
  let workspaceB: { id: string };
  let inB: string;
  const a = clientFor(session("iso-a"));

  beforeAll(async () => {
    workspaceA = await onboard("iso-a");
    workspaceB = await onboard("iso-b");
    await seedConversation(workspaceA.id, { state: "agent" });
    inB = await seedConversation(workspaceB.id, {
      state: "waiting",
      lastVisitorMessageAt: new Date(),
    });
  });

  it("lists only the owner's workspace", async () => {
    const listA = await a.dashboard.conversations.list();
    expect(listA).toHaveLength(1);
    expect(listA.map((c) => c.id)).not.toContain(inB);
    const listB = await clientFor(
      session("iso-b"),
    ).dashboard.conversations.list();
    expect(listB.map((c) => c.id)).toEqual([inB]);
  });

  it("treats another workspace's conversation as missing", async () => {
    const before = await snapshot(workspaceB.id, inB);
    const id = inB;
    await expectCode(
      a.dashboard.conversations.get({ id }),
      "CONVERSATION_NOT_FOUND",
    );
    await expectCode(
      a.dashboard.conversations.reply({ id, body: "Hi from A" }),
      "CONVERSATION_NOT_FOUND",
    );
    await expectCode(
      a.dashboard.conversations.takeOver({ id }),
      "CONVERSATION_NOT_FOUND",
    );
    await expectCode(
      a.dashboard.conversations.close({ id }),
      "CONVERSATION_NOT_FOUND",
    );
    await expectCode(
      a.dashboard.conversations.markRead({ id }),
      "CONVERSATION_NOT_FOUND",
    );
    // Exactly like an ID that exists nowhere.
    await expectCode(
      a.dashboard.conversations.get({ id: randomUUID() }),
      "CONVERSATION_NOT_FOUND",
    );
    expect(await snapshot(workspaceB.id, inB)).toEqual(before);
  });

  it("ignores a smuggled workspaceId", async () => {
    const list = (await loose(a.dashboard.conversations.list)({
      workspaceId: workspaceB.id,
    })) as Array<{ id: string }>;
    expect(list.map((c) => c.id)).not.toContain(inB);
    await expectCode(
      loose(a.dashboard.conversations.get)({
        id: inB,
        workspaceId: workspaceB.id,
      }),
      "CONVERSATION_NOT_FOUND",
    );
    await expectCode(
      loose(a.dashboard.conversations.close)({
        id: inB,
        workspaceId: workspaceB.id,
      }),
      "CONVERSATION_NOT_FOUND",
    );
  });

  it("refuses unauthenticated callers", async () => {
    const anonymous = clientFor(null);
    await expectCode(anonymous.dashboard.conversations.list(), "UNAUTHORIZED");
    await expectCode(
      anonymous.dashboard.conversations.get({ id: inB }),
      "UNAUTHORIZED",
    );
    await expectCode(
      anonymous.dashboard.conversations.reply({ id: inB, body: "Hi" }),
      "UNAUTHORIZED",
    );
    await expectCode(
      anonymous.dashboard.conversations.markRead({ id: inB }),
      "UNAUTHORIZED",
    );
  });
});

describe("list", () => {
  const owner = clientFor(session("list"));
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const { id } = await onboard("list");
    ids.oldWaiting = await seedConversation(id, {
      state: "waiting",
      lastActivityAt: minutesAgo(90),
      lastVisitorMessageAt: minutesAgo(90),
    });
    ids.newWaiting = await seedConversation(id, {
      state: "waiting",
      lastActivityAt: minutesAgo(30),
    });
    ids.recentAgent = await seedConversation(id, {
      state: "agent",
      lastActivityAt: minutesAgo(1),
      lastVisitorMessageAt: minutesAgo(1),
      ownerReadAt: minutesAgo(5),
      messages: [
        { sender: "visitor", body: "Do you ship to Spain?" },
        { sender: "agent", body: "Yes, in 3 days." },
      ],
    });
    ids.olderHuman = await seedConversation(id, {
      state: "human",
      lastActivityAt: minutesAgo(10),
      lastVisitorMessageAt: minutesAgo(20),
      ownerReadAt: minutesAgo(15),
    });
    ids.closed = await seedConversation(id, {
      state: "closed",
      lastActivityAt: minutesAgo(5),
      messages: [
        { sender: "visitor", body: "Thanks!" },
        { sender: "system", body: "This conversation was closed." },
      ],
    });
  });

  it("puts Waiting first, then newest activity", async () => {
    const list = await owner.dashboard.conversations.list();
    expect(list.map((c) => c.id)).toEqual([
      ids.newWaiting,
      ids.oldWaiting,
      ids.recentAgent,
      ids.closed,
      ids.olderHuman,
    ]);
  });

  it("carries the latest chat message and counts", async () => {
    const list = await owner.dashboard.conversations.list();
    const agent = list.find((c) => c.id === ids.recentAgent)!;
    expect(agent.latestMessage?.body).toBe("Yes, in 3 days.");
    expect(agent.latestMessage?.sender).toBe("agent");
    expect(agent.messageCount).toBe(2);
    expect(agent.visitor.city).toBe("Lyon");
    // System lines are neither previewed nor counted.
    const closed = list.find((c) => c.id === ids.closed)!;
    expect(closed.latestMessage?.body).toBe("Thanks!");
    expect(closed.messageCount).toBe(1);
  });

  it("is unread when a visitor message is newer than the owner's read", async () => {
    const list = await owner.dashboard.conversations.list();
    const unread = Object.fromEntries(list.map((c) => [c.id, c.unread]));
    expect(unread[ids.oldWaiting]).toBe(true); // never read
    expect(unread[ids.newWaiting]).toBe(false); // no visitor message time
    expect(unread[ids.recentAgent]).toBe(true); // newer than the read
    expect(unread[ids.olderHuman]).toBe(false); // read since
  });

  it("markRead clears unread", async () => {
    await owner.dashboard.conversations.markRead({ id: ids.recentAgent });
    const list = await owner.dashboard.conversations.list();
    expect(list.find((c) => c.id === ids.recentAgent)?.unread).toBe(false);
  });
});

describe("owner actions", () => {
  let workspaceId: string;
  const label = "actions";
  const owner = clientFor(session(label));

  beforeAll(async () => {
    workspaceId = (await onboard(label)).id;
  });

  it("get returns the full history, oldest first", async () => {
    const id = await seedConversation(workspaceId, {
      state: "waiting",
      messages: [
        { sender: "system", body: "Please wait.", event: "waiting" },
        { sender: "visitor", body: "First" },
        { sender: "visitor", body: "Second" },
      ],
    });
    const detail = await owner.dashboard.conversations.get({ id });
    expect(detail.messages.map((m) => m.body)).toEqual([
      "Please wait.",
      "First",
      "Second",
    ]);
    expect(detail.latestMessage?.body).toBe("Second");
  });

  it("a reply in Waiting takes over: takeover line, then the owner message", async () => {
    const id = await seedConversation(workspaceId, {
      state: "waiting",
      lastVisitorMessageAt: new Date(),
    });
    const detail = await owner.dashboard.conversations.reply({
      id,
      body: "  Hi, I can help.  ",
    });
    expect(detail.state).toBe("human");
    expect(detail.unread).toBe(false);
    const [, takeover, reply] = detail.messages;
    expect(detail.messages).toHaveLength(3);
    expect(takeover).toMatchObject({
      sender: "system",
      event: "takeover",
      body: "Sam joined the conversation",
    });
    expect(reply).toMatchObject({
      sender: "owner",
      body: "Hi, I can help.",
      authorName: "Sam",
      event: null,
    });
    const row = await createWorkspaceDb(workspaceId).message.findUnique({
      where: { id: reply!.id },
    });
    expect(row?.authorUserId).toBe(session(label).user.id);
  });

  it("a reply in Human adds only the message", async () => {
    const id = await seedConversation(workspaceId, { state: "human" });
    const detail = await owner.dashboard.conversations.reply({
      id,
      body: "Anything else?",
    });
    expect(detail.state).toBe("human");
    expect(detail.messages.map((m) => m.sender)).toEqual(["visitor", "owner"]);
  });

  it("take over moves Agent to Human with the takeover line", async () => {
    const id = await seedConversation(workspaceId, { state: "agent" });
    const detail = await owner.dashboard.conversations.takeOver({ id });
    expect(detail.state).toBe("human");
    expect(detail.messages.at(-1)).toMatchObject({
      sender: "system",
      event: "takeover",
    });
    await expectCode(
      owner.dashboard.conversations.takeOver({ id }),
      "INVALID_STATE",
    );
  });

  it.each(["agent", "waiting", "human"] as const)(
    "close from %s adds the closed line",
    async (state) => {
      const id = await seedConversation(workspaceId, { state });
      const detail = await owner.dashboard.conversations.close({ id });
      expect(detail.state).toBe("closed");
      expect(detail.closedAt).not.toBeNull();
      expect(detail.messages.at(-1)).toMatchObject({
        sender: "system",
        event: "closed",
        body: "This conversation was closed.",
      });
    },
  );

  it("refuses reply, take over and close on Closed, and changes nothing", async () => {
    const id = await seedConversation(workspaceId, { state: "closed" });
    const before = await snapshot(workspaceId, id);
    await expectCode(
      owner.dashboard.conversations.reply({ id, body: "Hello?" }),
      "INVALID_STATE",
    );
    await expectCode(
      owner.dashboard.conversations.takeOver({ id }),
      "INVALID_STATE",
    );
    await expectCode(
      owner.dashboard.conversations.close({ id }),
      "INVALID_STATE",
    );
    expect(await snapshot(workspaceId, id)).toEqual(before);
  });
});
