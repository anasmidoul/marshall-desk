/**
 * The public widget procedures (`widget.*`): visitor identity, visitor JWTs,
 * visitor details and conversations started from the widget. Runs against
 * the real Development database as the app role.
 *
 * Workspaces are onboarded through the onboarding procedure with user IDs
 * unique per run; afterAll deletes them (visitors, conversations and
 * messages go with them through ON DELETE CASCADE).
 */
import { randomUUID } from "node:crypto";

import { createWorkspaceDb } from "@marshal-desk/db";
import { WAITING_NOTICE } from "@marshal-desk/shared";
import { createRouterClient, ORPCError } from "@orpc/server";
import { SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { AvatarStorage, InitialContext, Session } from "@/server/context";
import { disabledPublisher } from "@/server/realtime/publish";
import { router } from "@/server/router";
import { createS3KnowledgeStorage } from "@/server/storage";
import { createWidgetRouter } from "@/server/widget/router";
import { hashVisitorKey } from "@/server/widget/session";
import { mintVisitorToken } from "@/server/widget/tokens";

/** Knowledge storage is not used here; any bucket call fails as unconfigured. */
const unconfiguredKnowledgeStorage = createS3KnowledgeStorage({});

const runId = randomUUID().slice(0, 8);
const createdWorkspaceIds = new Set<string>();
const ENDPOINT = "https://storage.example.test";

const storage: AvatarStorage = {
  presignPut: () => Promise.reject(new Error("storage not expected")),
  head: () => Promise.reject(new Error("storage not expected")),
  readPrefix: () => Promise.reject(new Error("storage not expected")),
  delete: () => Promise.reject(new Error("storage not expected")),
  publicUrl: (key) => `${ENDPOINT}/user-profile-images/${key}`,
};

const CHROME_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IP = "203.0.113.77";
const HOST = "https://shop.example.com";

// ---------------------------------------------------------------------------
// Helpers

function session(label: string): Session {
  return {
    user: {
      id: `widget-test-${runId}-${label}`,
      name: `Owner ${label}`,
      email: `${label}-${runId}@example.test`,
      emailVerified: true,
    },
  };
}

function ownerClient(label: string) {
  const current = session(label);
  return createRouterClient(router, {
    context: {
      getSession: async () => current,
      storage,
      knowledgeStorage: unconfiguredKnowledgeStorage,
      publisher: disabledPublisher,
      defer: () => {},
    },
  });
}

/** A request as the widget sends it; the owner session is never consulted. */
function widgetContext(
  options: { token?: string; headers?: Record<string, string> } = {},
): InitialContext {
  const headers: Record<string, string> = {
    "user-agent": CHROME_MAC,
    "x-real-ip": IP,
    "x-forwarded-for": IP,
    ...options.headers,
  };
  if (options.token) headers["authorization"] = `Bearer ${options.token}`;
  return {
    getSession: () => Promise.reject(new Error("owner session not expected")),
    storage,
    knowledgeStorage: unconfiguredKnowledgeStorage,
    publisher: disabledPublisher,
    defer: () => {},
    request: new Request("http://localhost:3000/api/rpc", { headers }),
  };
}

function widget(token?: string, headers?: Record<string, string>) {
  return createRouterClient(router, {
    context: widgetContext({ token, headers }),
  }).widget;
}

/** The widget router with a Ready knowledge source (agent on when enabled). */
function widgetWithAgent(token?: string) {
  return createRouterClient(
    createWidgetRouter({ hasReadySource: async () => true }),
    { context: widgetContext({ token }) },
  );
}

type Workspace = { id: string; widgetKey: string };

async function onboard(label: string, domains: string[] = []) {
  const owner = ownerClient(label);
  const workspace = await owner.onboarding.createWorkspace({
    name: `Widget ${label}`,
  });
  createdWorkspaceIds.add(workspace.id);
  for (const domain of domains) await owner.dashboard.domains.add({ domain });
  const settings = await owner.dashboard.settings.get();
  return { id: workspace.id, widgetKey: settings.widgetKey } as Workspace;
}

async function startSession(
  workspace: Workspace,
  input: { visitorKey?: string; details?: Record<string, string> } = {},
  headers?: Record<string, string>,
) {
  return widget(undefined, headers).session({
    widgetKey: workspace.widgetKey,
    hostOrigin: "http://localhost:5555",
    ...input,
  });
}

async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ORPCError);
  expect((error as ORPCError<string, unknown>).code).toBe(code);
}

function secretKey() {
  return new TextEncoder().encode(process.env["VISITOR_JWT_SECRET"]!);
}

function claimsOf(token: string): Record<string, unknown> {
  return JSON.parse(
    Buffer.from(token.split(".")[1]!, "base64url").toString("utf8"),
  );
}

async function signed(
  payload: Record<string, unknown>,
  options: { aud?: string; exp?: number; key?: Uint8Array } = {},
) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    scope: ["conversation:read", "conversation:write"],
    ...payload,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(options.aud ?? "marshaldesk-widget")
    .setIssuedAt(now - 10)
    .setExpirationTime(options.exp ?? now + 600)
    .sign(options.key ?? secretKey());
}

afterAll(async () => {
  for (const id of createdWorkspaceIds) {
    await createWorkspaceDb(id).workspace.deleteMany({});
  }
});

let a: Workspace;
let b: Workspace;

beforeAll(async () => {
  [a, b] = await Promise.all([
    onboard("a", ["shop.example.com"]),
    onboard("b"),
  ]);
});

// ---------------------------------------------------------------------------

describe("widget.config", () => {
  it("returns the public configuration for a real key", async () => {
    const config = await widget().config({ widgetKey: a.widgetKey });
    const row = await createWorkspaceDb(a.id).workspace.findUniqueOrThrow({
      where: { id: a.id },
    });
    expect(config).toEqual({
      workspaceName: "Widget a",
      agentName: row.agentName,
      greeting: row.greeting,
      color: "blue",
      position: "bottom-right",
      avatarUrl: null,
      // The switch is on, but there is no Ready knowledge source yet.
      agentOn: false,
      suggestedQuestions: [],
    });
  });

  it("derives the avatar URL from the stored key", async () => {
    const key = `avatars/${b.id}/${randomUUID()}.png`;
    await createWorkspaceDb(b.id).workspace.update({
      where: { id: b.id },
      data: { agentAvatarKey: key },
    });
    const config = await widget().config({ widgetKey: b.widgetKey });
    expect(config.avatarUrl).toBe(`${ENDPOINT}/user-profile-images/${key}`);
  });

  it("reports the agent on with a Ready source and the switch on", async () => {
    const config = await widgetWithAgent().config({ widgetKey: a.widgetKey });
    expect(config.agentOn).toBe(true);
  });

  it("answers WIDGET_NOT_FOUND for an unknown key", async () => {
    await expectCode(
      widget().config({ widgetKey: "AAAAAAAAAAAAAAAAAAAAAAAA" }),
      "WIDGET_NOT_FOUND",
    );
  });
});

describe("widget.session", () => {
  it("creates a visitor, storing only the key's hash and no IP or raw UA", async () => {
    const result = await startSession(
      a,
      {
        details: {
          timezone: "Europe/Berlin",
          language: "de-DE",
          pageUrl: "https://shop.example.com/pricing?x=1",
          referrer: "javascript:alert(1)",
        },
      },
      { "x-vercel-ip-country": "DE", "x-vercel-ip-city": "M%C3%BCnchen" },
    );
    expect(result.visitorKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.conversationId).toBeNull();

    const row = await createWorkspaceDb(a.id).visitor.findUniqueOrThrow({
      where: { id: result.visitorId },
    });
    expect(row.keyHash).toBe(hashVisitorKey(result.visitorKey));
    expect(row).toMatchObject({
      country: "DE",
      city: "München",
      timezone: "Europe/Berlin",
      language: "de-DE",
      browser: "Chrome 131",
      os: "macOS",
      pageUrl: "https://shop.example.com/pricing?x=1",
      referrer: null,
    });
    const stored = JSON.stringify(row);
    expect(stored).not.toContain(result.visitorKey);
    expect(stored).not.toContain(IP);
    expect(stored).not.toContain("Mozilla");

    const claims = claimsOf(result.token);
    expect(claims).toMatchObject({
      aud: "marshaldesk-widget",
      sub: result.visitorId,
      wid: a.id,
      cid: "",
      scope: ["conversation:read", "conversation:write"],
    });
    expect((claims.exp as number) - (claims.iat as number)).toBe(900);
    expect(new Date(result.expiresAt).getTime()).toBe(
      (claims.exp as number) * 1000,
    );
  });

  it("keeps a returning visitor's identity and resumes the open conversation", async () => {
    const first = await startSession(a);
    const sent = await widget(first.token).sendMessage({ body: "Hello" });

    const again = await startSession(a, {
      visitorKey: first.visitorKey,
      details: { language: "fr" },
    });
    expect(again.visitorId).toBe(first.visitorId);
    expect(again.visitorKey).toBe(first.visitorKey);
    expect(again.conversationId).toBe(sent.conversation!.id);
    expect(claimsOf(again.token).cid).toBe(sent.conversation!.id);

    const row = await createWorkspaceDb(a.id).visitor.findUniqueOrThrow({
      where: { id: first.visitorId },
    });
    expect(row.language).toBe("fr");
    expect(row.lastSeenAt.getTime()).toBeGreaterThanOrEqual(
      row.createdAt.getTime(),
    );
  });

  it("gives an unknown key a new visitor with a fresh key", async () => {
    const stranger = "x".repeat(43);
    const result = await startSession(a, { visitorKey: stranger });
    expect(result.visitorKey).not.toBe(stranger);
    const row = await createWorkspaceDb(a.id).visitor.findUniqueOrThrow({
      where: { id: result.visitorId },
    });
    expect(row.keyHash).toBe(hashVisitorKey(result.visitorKey));
  });

  it("doesn't recognise a visitor key in another workspace", async () => {
    const inA = await startSession(a);
    const inB = await startSession(b, { visitorKey: inA.visitorKey });
    expect(inB.visitorId).not.toBe(inA.visitorId);
    expect(inB.visitorKey).not.toBe(inA.visitorKey);
  });

  describe("origin check", () => {
    const call = (origins: { hostOrigin?: string; referrerOrigin?: string }) =>
      widget().session({ widgetKey: a.widgetKey, ...origins });

    it("accepts an allowed https domain", async () => {
      await expect(call({ hostOrigin: HOST })).resolves.toBeTruthy();
      await expect(call({ referrerOrigin: HOST })).resolves.toBeTruthy();
      await expect(
        call({ hostOrigin: HOST, referrerOrigin: HOST }),
      ).resolves.toBeTruthy();
    });

    it("accepts localhost on any port", async () => {
      await expect(
        call({ hostOrigin: "http://localhost:5555" }),
      ).resolves.toBeTruthy();
      await expect(
        call({ referrerOrigin: "https://localhost:8443" }),
      ).resolves.toBeTruthy();
    });

    it("refuses http on a real domain, unknown domains and missing origins", async () => {
      await expectCode(
        call({ hostOrigin: "http://shop.example.com" }),
        "ORIGIN_NOT_ALLOWED",
      );
      await expectCode(
        call({ hostOrigin: "https://evil.example" }),
        "ORIGIN_NOT_ALLOWED",
      );
      await expectCode(call({}), "ORIGIN_NOT_ALLOWED");
      await expectCode(
        call({ hostOrigin: HOST, referrerOrigin: "https://evil.example" }),
        "ORIGIN_NOT_ALLOWED",
      );
      await expectCode(
        call({ hostOrigin: "https://evil.example", referrerOrigin: HOST }),
        "ORIGIN_NOT_ALLOWED",
      );
    });

    it("answers WIDGET_NOT_FOUND for an unknown key", async () => {
      await expectCode(
        widget().session({
          widgetKey: "AAAAAAAAAAAAAAAAAAAAAAAA",
          hostOrigin: HOST,
        }),
        "WIDGET_NOT_FOUND",
      );
    });
  });
});

describe("visitor token", () => {
  let visitorId: string;

  beforeAll(async () => {
    ({ visitorId } = await startSession(a));
  });

  const refused = (token?: string) =>
    expectCode(widget(token).conversation(), "VISITOR_UNAUTHORIZED");

  it("is required", async () => {
    await refused();
    await expectCode(
      widget().sendMessage({ body: "hi" }),
      "VISITOR_UNAUTHORIZED",
    );
    await expectCode(widget().requestHuman(), "VISITOR_UNAUTHORIZED");
    await expectCode(
      createRouterClient(router, {
        context: { ...widgetContext(), request: undefined },
      }).widget.conversation(),
      "VISITOR_UNAUTHORIZED",
    );
  });

  it("works when well formed", async () => {
    const token = await signed({ sub: visitorId, wid: a.id, cid: "" });
    await expect(widget(token).conversation()).resolves.toEqual({
      conversation: null,
      messages: [],
    });
  });

  it("refuses another audience, even with the same secret", async () => {
    await refused(
      await signed(
        { sub: visitorId, wid: a.id, cid: "" },
        { aud: "marshaldesk-realtime" },
      ),
    );
  });

  it("refuses an expired token", async () => {
    await refused(
      await signed(
        { sub: visitorId, wid: a.id, cid: "" },
        { exp: Math.floor(Date.now() / 1000) - 60 },
      ),
    );
  });

  it("refuses a token signed with another secret", async () => {
    await refused(
      await signed(
        { sub: visitorId, wid: a.id, cid: "" },
        { key: new TextEncoder().encode("x".repeat(64)) },
      ),
    );
  });

  it("refuses alg none", async () => {
    const part = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const token = `${part({ alg: "none", typ: "JWT" })}.${part({
      sub: visitorId,
      wid: a.id,
      cid: "",
      aud: "marshaldesk-widget",
      scope: ["conversation:read", "conversation:write"],
      iat: now,
      exp: now + 600,
    })}.`;
    await refused(token);
  });

  it("refuses missing claims and scopes", async () => {
    await refused(await signed({ sub: visitorId, wid: a.id }));
    await refused(
      await signed({ sub: visitorId, wid: a.id, cid: "", scope: [] }),
    );
    await refused(await signed({ sub: visitorId, cid: "" }));
    await refused(await signed({ sub: "not-a-uuid", wid: a.id, cid: "" }));
  });

  it("refuses a visitor of another workspace or a deleted visitor", async () => {
    await refused(await signed({ sub: visitorId, wid: b.id, cid: "" }));
    const gone = await startSession(a);
    await createWorkspaceDb(a.id).visitor.delete({
      where: { id: gone.visitorId },
    });
    await refused(gone.token);
  });
});

describe("conversation access", () => {
  it("never shows another visitor's conversation, in the same or another workspace", async () => {
    const owner = await startSession(a);
    const ownerSent = await widget(owner.token).sendMessage({
      body: "My order is late",
    });
    const theirs = ownerSent.conversation!.id;

    const other = await startSession(a);
    const { token: forged } = await mintVisitorToken({
      visitorId: other.visitorId,
      workspaceId: a.id,
      conversationId: theirs,
    });
    await expect(widget(forged).conversation()).resolves.toEqual({
      conversation: null,
      messages: [],
    });
    // Writing with it starts the visitor's own conversation instead.
    const sent = await widget(forged).sendMessage({ body: "Hi" });
    expect(sent.conversation!.id).not.toBe(theirs);
    expect(claimsOf(sent.session!.token).cid).toBe(sent.conversation!.id);
    const theirMessages = await createWorkspaceDb(a.id).message.count({
      where: { conversationId: theirs },
    });
    expect(theirMessages).toBe(ownerSent.messages.length);

    // A workspace B visitor with workspace A's conversation ID.
    const inB = await startSession(b);
    const { token: crossWorkspace } = await mintVisitorToken({
      visitorId: inB.visitorId,
      workspaceId: b.id,
      conversationId: theirs,
    });
    await expect(widget(crossWorkspace).conversation()).resolves.toEqual({
      conversation: null,
      messages: [],
    });
    const sentInB = await widget(crossWorkspace).sendMessage({ body: "Yo" });
    expect(sentInB.conversation!.id).not.toBe(theirs);
    expect(
      await createWorkspaceDb(a.id).message.count({
        where: { conversationId: theirs },
      }),
    ).toBe(ownerSent.messages.length);
  });

  it("keeps a scoped transaction inside its workspace", async () => {
    const inB = await startSession(b);
    const sent = await widget(inB.token).sendMessage({ body: "B's secret" });
    const conversationB = sent.conversation!.id;

    const result = await createWorkspaceDb(a.id).transaction(async (tx) => {
      const found = await tx.conversation.findUnique({
        where: { id: conversationB },
      });
      const messages = await tx.message.findMany({
        where: { conversationId: conversationB },
      });
      const updated = await tx.conversation.updateMany({
        where: { id: conversationB },
        data: { state: "closed" },
      });
      return { found, messages, updated: updated.count };
    });
    expect(result).toEqual({ found: null, messages: [], updated: 0 });
    const still = await createWorkspaceDb(b.id).conversation.findUnique({
      where: { id: conversationB },
    });
    expect(still!.state).toBe("waiting");
  });
});

describe("widget.sendMessage", () => {
  it("starts a conversation in Waiting with the greeting, the message and the notice", async () => {
    const started = await startSession(a);
    const sent = await widget(started.token).sendMessage({
      body: "  Where is my order?  ",
    });
    const greeting = (await widget().config({ widgetKey: a.widgetKey }))
      .greeting;

    expect(sent.conversation!.state).toBe("waiting");
    expect(
      sent.messages.map((m) => [m.sender, m.body, m.event, m.authorName]),
    ).toEqual([
      ["agent", greeting, null, null],
      ["visitor", "Where is my order?", null, null],
      ["system", WAITING_NOTICE, "waiting", null],
    ]);
    expect(sent.session).not.toBeNull();
    const claims = claimsOf(sent.session!.token);
    expect(claims).toMatchObject({
      sub: started.visitorId,
      wid: a.id,
      cid: sent.conversation!.id,
    });

    const row = await createWorkspaceDb(a.id).conversation.findUniqueOrThrow({
      where: { id: sent.conversation!.id },
    });
    expect(row.visitorId).toBe(started.visitorId);
    expect(row.lastVisitorMessageAt).not.toBeNull();

    // A second message appends; the token stays.
    const second = await widget(sent.session!.token).sendMessage({
      body: "Order 1234",
    });
    expect(second.session).toBeNull();
    expect(second.conversation!.id).toBe(sent.conversation!.id);
    expect(second.messages.map((m) => m.body)).toEqual([
      greeting,
      "Where is my order?",
      WAITING_NOTICE,
      "Order 1234",
    ]);

    // The conversation reads back the same way.
    const read = await widget(sent.session!.token).conversation();
    expect(read.conversation).toEqual(second.conversation);
    expect(read.messages).toEqual(second.messages);
  });

  it("appends to the open conversation another tab started", async () => {
    const started = await startSession(a);
    const first = await widget(started.token).sendMessage({ body: "Tab 1" });
    // The second tab still holds the token from before the first message.
    const second = await widget(started.token).sendMessage({ body: "Tab 2" });
    expect(second.conversation!.id).toBe(first.conversation!.id);
    expect(second.session).not.toBeNull();
    expect(claimsOf(second.session!.token).cid).toBe(first.conversation!.id);
  });

  it("starts a new conversation after Closed, with a new token", async () => {
    const started = await startSession(a);
    const first = await widget(started.token).sendMessage({ body: "One" });
    const token = first.session!.token;
    await createWorkspaceDb(a.id).conversation.update({
      where: { id: first.conversation!.id },
      data: { state: "closed", closedAt: new Date() },
    });

    // The closed conversation still reads back (the widget shows the notice).
    const closed = await widget(token).conversation();
    expect(closed.conversation).toEqual({
      id: first.conversation!.id,
      state: "closed",
    });

    const next = await widget(token).sendMessage({ body: "Two" });
    expect(next.conversation!.id).not.toBe(first.conversation!.id);
    expect(next.conversation!.state).toBe("waiting");
    expect(next.messages.map((m) => m.sender)).toEqual([
      "agent",
      "visitor",
      "system",
    ]);
    expect(claimsOf(next.session!.token).cid).toBe(next.conversation!.id);
  });

  it("creates exactly one open conversation for concurrent first messages", async () => {
    const started = await startSession(a);
    const results = await Promise.all(
      [1, 2, 3].map((n) =>
        widget(started.token).sendMessage({ body: `Hello ${n}` }),
      ),
    );
    const ids = new Set(results.map((r) => r.conversation!.id));
    expect(ids.size).toBe(1);
    const open = await createWorkspaceDb(a.id).conversation.findMany({
      where: { visitorId: started.visitorId, state: { not: "closed" } },
    });
    expect(open).toHaveLength(1);
    const messages = await createWorkspaceDb(a.id).message.findMany({
      where: { conversationId: open[0]!.id },
    });
    // One greeting, one notice, three visitor messages.
    expect(messages.filter((m) => m.sender === "visitor")).toHaveLength(3);
    expect(messages.filter((m) => m.sender === "agent")).toHaveLength(1);
    expect(messages.filter((m) => m.sender === "system")).toHaveLength(1);
  });

  it("starts in Agent without the notice when the agent is on", async () => {
    const started = await startSession(a);
    const sent = await widgetWithAgent(started.token).sendMessage({
      body: "Hi",
    });
    expect(sent.conversation!.state).toBe("agent");
    expect(sent.messages.map((m) => m.sender)).toEqual(["agent", "visitor"]);
  });

  it("keeps an Agent conversation in Agent", async () => {
    const started = await startSession(a);
    const seeded = await createWorkspaceDb(a.id).conversation.create({
      data: {
        workspaceId: a.id,
        visitorId: started.visitorId,
        state: "agent",
      },
    });
    const resumed = await startSession(a, { visitorKey: started.visitorKey });
    expect(resumed.conversationId).toBe(seeded.id);
    const sent = await widget(resumed.token).sendMessage({ body: "Still?" });
    expect(sent.conversation).toEqual({ id: seeded.id, state: "agent" });
    expect(sent.session).toBeNull();
    expect(sent.messages.map((m) => m.body)).toEqual(["Still?"]);
  });

  it("validates the body", async () => {
    const { token } = await startSession(a);
    await expectCode(widget(token).sendMessage({ body: "   " }), "BAD_REQUEST");
    await expectCode(
      widget(token).sendMessage({ body: "x".repeat(4001) }),
      "BAD_REQUEST",
    );
    await expect(
      widget(token).sendMessage({ body: "x".repeat(4000) }),
    ).resolves.toBeTruthy();
  });
});

describe("widget.requestHuman", () => {
  async function seededAgentConversation() {
    const started = await startSession(a);
    const seeded = await createWorkspaceDb(a.id).conversation.create({
      data: {
        workspaceId: a.id,
        visitorId: started.visitorId,
        state: "agent",
      },
    });
    const { token } = await startSession(a, {
      visitorKey: started.visitorKey,
    });
    return { token, conversationId: seeded.id };
  }

  it("moves Agent to Waiting with the notice when the agent is on", async () => {
    const { token, conversationId } = await seededAgentConversation();
    const result = await widgetWithAgent(token).requestHuman();
    expect(result.conversation).toEqual({
      id: conversationId,
      state: "waiting",
    });
    expect(result.messages.map((m) => [m.sender, m.body, m.event])).toEqual([
      ["system", WAITING_NOTICE, "waiting"],
    ]);
    // Already Waiting.
    await expectCode(widgetWithAgent(token).requestHuman(), "INVALID_STATE");
  });

  it("is refused while the agent is off", async () => {
    const { token } = await seededAgentConversation();
    await expectCode(widget(token).requestHuman(), "INVALID_STATE");
  });

  it("is refused before the first message", async () => {
    const { token } = await startSession(a);
    await expectCode(widgetWithAgent(token).requestHuman(), "INVALID_STATE");
  });
});
