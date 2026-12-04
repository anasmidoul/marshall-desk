import { SignJWT, type JWTPayload } from "jose";
import { describe, expect, it } from "vitest";

import {
  conversationRoom,
  parseRoomName,
  REALTIME_AUDIENCE,
  VISITOR_AUDIENCE,
} from "@marshal-desk/shared";

import {
  authorizeConnect,
  authorizePublish,
  constantTimeEqual,
  parseClientMessage,
  parsePublishedEvent,
  readIdentityHeaders,
  type RealtimeConfig,
  type RoomRef,
} from "../src/authorize";

const config: RealtimeConfig = {
  APP_ORIGIN: "http://localhost:3000",
  VISITOR_JWT_SECRET: "visitor-secret-0123456789abcdef0123456789",
  REALTIME_TICKET_SECRET: "ticket-secret-0123456789abcdef0123456789",
  REALTIME_PUBLISH_SECRET: "publish-secret-0123456789abcdef012345678",
};

const WID = "0190a5b4-1c2d-7e3f-8a4b-5c6d7e8f9a0b";
const OTHER_WID = "0190a5b4-1c2d-7e3f-8a4b-000000000001";
const CID = "0190a5b4-aaaa-7bbb-8ccc-dddddddddddd";
const OTHER_CID = "0190a5b4-aaaa-7bbb-8ccc-000000000002";

const workspaceLobby: RoomRef = { className: "Workspace", name: WID };
const conversationLobby: RoomRef = {
  className: "Conversation",
  name: conversationRoom(WID, CID),
};

const now = () => Math.floor(Date.now() / 1000);

async function sign(
  payload: JWTPayload,
  secret: string,
  alg = "HS256",
): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg })
    .sign(new TextEncoder().encode(secret));
}

function ownerTicket(
  overrides: JWTPayload = {},
  secret = config.REALTIME_TICKET_SECRET,
) {
  return sign(
    {
      aud: REALTIME_AUDIENCE,
      sub: "user_1",
      wid: WID,
      role: "owner",
      exp: now() + 60,
      sexp: now() + 900,
      ...overrides,
    },
    secret,
  );
}

function visitorJwt(
  overrides: JWTPayload = {},
  secret = config.VISITOR_JWT_SECRET,
) {
  return sign(
    {
      aud: VISITOR_AUDIENCE,
      sub: "visitor_1",
      wid: WID,
      cid: CID,
      scope: ["conversation:read", "conversation:write"],
      exp: now() + 900,
      ...overrides,
    },
    secret,
  );
}

function upgrade(
  lobby: RoomRef,
  token: string | null,
  headers: Record<string, string> = {},
): Request {
  const url = new URL(
    `http://realtime.test/parties/${lobby.className.toLowerCase()}/${lobby.name}`,
  );
  url.searchParams.set("_pk", "conn-1");
  if (token !== null) url.searchParams.set("token", token);
  return new Request(url, {
    headers: {
      Upgrade: "websocket",
      Origin: config.APP_ORIGIN,
      ...headers,
    },
  });
}

async function connect(lobby: RoomRef, token: string | null, headers = {}) {
  return authorizeConnect(upgrade(lobby, token, headers), lobby, config);
}

function expectRefused(result: Request | Response, status = 401) {
  expect(result).toBeInstanceOf(Response);
  expect((result as Response).status).toBe(status);
}

describe("owner room ticket", () => {
  it("connects to the workspace room of its workspace", async () => {
    const result = await connect(workspaceLobby, await ownerTicket());
    expect(result).toBeInstanceOf(Request);
    const identity = readIdentityHeaders((result as Request).headers);
    expect(identity).toMatchObject({ role: "owner", sub: "user_1" });
  });

  it("connects to a conversation room of its workspace", async () => {
    const result = await connect(conversationLobby, await ownerTicket());
    expect(result).toBeInstanceOf(Request);
  });

  it("uses sexp as the session expiry", async () => {
    const sexp = now() + 600;
    const result = await connect(workspaceLobby, await ownerTicket({ sexp }));
    expect(readIdentityHeaders((result as Request).headers)?.exp).toBe(sexp);
  });

  it("is refused for another workspace (workspace room)", async () => {
    const token = await ownerTicket({ wid: OTHER_WID });
    expectRefused(await connect(workspaceLobby, token));
  });

  it("is refused for another workspace (conversation room)", async () => {
    const token = await ownerTicket({ wid: OTHER_WID });
    expectRefused(await connect(conversationLobby, token));
  });

  it("is refused when expired", async () => {
    const token = await ownerTicket({ exp: now() - 10 });
    expectRefused(await connect(workspaceLobby, token));
  });

  it("is refused when the session already expired", async () => {
    const token = await ownerTicket({ sexp: now() - 1 });
    expectRefused(await connect(workspaceLobby, token));
  });

  it("is refused when the session runs past the sanity cap", async () => {
    const token = await ownerTicket({ sexp: now() + 60 + 3601 });
    expectRefused(await connect(workspaceLobby, token));
  });

  it("is refused without sexp or with another role", async () => {
    expectRefused(
      await connect(workspaceLobby, await ownerTicket({ sexp: undefined })),
    );
    expectRefused(
      await connect(workspaceLobby, await ownerTicket({ role: "visitor" })),
    );
  });

  it("is refused when signed with the visitor secret", async () => {
    const token = await ownerTicket({}, config.VISITOR_JWT_SECRET);
    expectRefused(await connect(workspaceLobby, token));
  });
});

describe("visitor JWT", () => {
  it("connects to its own conversation room", async () => {
    const result = await connect(conversationLobby, await visitorJwt());
    expect(result).toBeInstanceOf(Request);
    expect(readIdentityHeaders((result as Request).headers)).toMatchObject({
      role: "visitor",
      sub: "visitor_1",
    });
  });

  it("is refused on a workspace room", async () => {
    expectRefused(await connect(workspaceLobby, await visitorJwt()));
  });

  it("is refused for another conversation", async () => {
    const token = await visitorJwt({ cid: OTHER_CID });
    expectRefused(await connect(conversationLobby, token));
  });

  it("is refused with an empty cid", async () => {
    expectRefused(
      await connect(conversationLobby, await visitorJwt({ cid: "" })),
    );
  });

  it("is refused for another workspace", async () => {
    const token = await visitorJwt({ wid: OTHER_WID });
    expectRefused(await connect(conversationLobby, token));
  });

  it("is refused without the conversation:read scope", async () => {
    const token = await visitorJwt({ scope: ["conversation:write"] });
    expectRefused(await connect(conversationLobby, token));
  });

  it("is refused when expired", async () => {
    const token = await visitorJwt({ exp: now() - 10 });
    expectRefused(await connect(conversationLobby, token));
  });

  it("is refused without exp", async () => {
    const token = await visitorJwt({ exp: undefined });
    expectRefused(await connect(conversationLobby, token));
  });

  it("is refused when signed with the ticket secret", async () => {
    const token = await visitorJwt({}, config.REALTIME_TICKET_SECRET);
    expectRefused(await connect(conversationLobby, token));
  });
});

describe("token checks", () => {
  it("refuses a missing token", async () => {
    expectRefused(await connect(workspaceLobby, null));
  });

  it("refuses an empty or malformed token", async () => {
    expectRefused(await connect(workspaceLobby, ""));
    expectRefused(await connect(workspaceLobby, "not-a-jwt"));
  });

  it("refuses an unknown audience", async () => {
    const token = await ownerTicket({ aud: "something-else" });
    expectRefused(await connect(workspaceLobby, token));
  });

  it("refuses a forged signature", async () => {
    const token = await ownerTicket({}, "attacker-secret-0123456789abcdef");
    expectRefused(await connect(workspaceLobby, token));
  });

  it("refuses a tampered payload", async () => {
    const [header, , signature] = (await ownerTicket()).split(".");
    const payload = Buffer.from(
      JSON.stringify({
        aud: REALTIME_AUDIENCE,
        sub: "user_1",
        wid: OTHER_WID,
        role: "owner",
        exp: now() + 60,
        sexp: now() + 900,
      }),
    ).toString("base64url");
    expectRefused(
      await connect(
        { className: "Workspace", name: OTHER_WID },
        `${header}.${payload}.${signature}`,
      ),
    );
  });

  it("refuses alg none", async () => {
    const encode = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const token = `${encode({ alg: "none", typ: "JWT" })}.${encode({
      aud: REALTIME_AUDIENCE,
      sub: "user_1",
      wid: WID,
      role: "owner",
      exp: now() + 60,
      sexp: now() + 900,
    })}.`;
    expectRefused(await connect(workspaceLobby, token));
  });

  it("refuses another HMAC algorithm", async () => {
    const token = await sign(
      {
        aud: REALTIME_AUDIENCE,
        sub: "user_1",
        wid: WID,
        role: "owner",
        exp: now() + 60,
        sexp: now() + 900,
      },
      config.REALTIME_TICKET_SECRET,
      "HS512",
    );
    expectRefused(await connect(workspaceLobby, token));
  });

  it("refuses when the secret is not configured", async () => {
    const token = await sign(
      {
        aud: REALTIME_AUDIENCE,
        sub: "user_1",
        wid: WID,
        role: "owner",
        exp: now() + 60,
        sexp: now() + 900,
      },
      "x",
    );
    const result = await authorizeConnect(
      upgrade(workspaceLobby, token),
      workspaceLobby,
      { ...config, REALTIME_TICKET_SECRET: "" },
    );
    expectRefused(result);
  });
});

describe("upgrade request hygiene", () => {
  it("refuses another Origin with 403", async () => {
    const token = await ownerTicket();
    expectRefused(
      await connect(workspaceLobby, token, { Origin: "https://evil.example" }),
      403,
    );
  });

  it("refuses a missing Origin with 403", async () => {
    const token = await ownerTicket();
    const req = upgrade(workspaceLobby, token);
    const headers = new Headers(req.headers);
    headers.delete("Origin");
    const result = await authorizeConnect(
      new Request(req.url, { headers }),
      workspaceLobby,
      config,
    );
    expectRefused(result, 403);
  });

  it("replaces forged identity headers and drops the token from the URL", async () => {
    const token = await ownerTicket();
    const result = (await connect(workspaceLobby, token, {
      "x-md-role": "visitor",
      "x-md-sub": "forged",
      "x-md-exp": "99999999999",
      "x-md-anything": "forged",
    })) as Request;
    expect(result).toBeInstanceOf(Request);
    expect(result.headers.get("x-md-role")).toBe("owner");
    expect(result.headers.get("x-md-sub")).toBe("user_1");
    expect(result.headers.get("x-md-anything")).toBeNull();
    expect(result.headers.get("upgrade")).toBe("websocket");
    const url = new URL(result.url);
    expect(url.searchParams.has("token")).toBe(false);
    expect(url.searchParams.get("_pk")).toBe("conn-1");
  });

  it("refuses forged identity headers without a token", async () => {
    expectRefused(
      await connect(workspaceLobby, null, {
        "x-md-role": "owner",
        "x-md-sub": "user_1",
        "x-md-exp": "99999999999",
      }),
    );
  });
});

describe("room names", () => {
  const malformed: RoomRef[] = [
    { className: "Workspace", name: WID.toUpperCase() },
    { className: "Workspace", name: "" },
    { className: "Workspace", name: "not-a-uuid" },
    { className: "Workspace", name: `${WID}.${CID}` },
    { className: "Conversation", name: WID },
    { className: "Conversation", name: `${WID}.` },
    { className: "Conversation", name: `.${CID}` },
    { className: "Conversation", name: `${WID}.${CID}.${CID}` },
    { className: "Conversation", name: `${WID}.${CID.toUpperCase()}` },
    { className: "Conversation", name: `${WID}..${CID}` },
    { className: "Conversation", name: `${WID}.nope` },
    { className: "Other", name: WID },
  ];

  it.each(malformed)("rejects $className room '$name'", async (lobby) => {
    expect(parseRoomName(lobby.className, lobby.name)).toBeNull();
    const result = await connect(lobby, await ownerTicket());
    expectRefused(result, 400);
  });

  it("parses well-formed names", () => {
    expect(parseRoomName("Workspace", WID)).toEqual({ wid: WID });
    expect(parseRoomName("Conversation", `${WID}.${CID}`)).toEqual({
      wid: WID,
      cid: CID,
    });
  });
});

describe("publishing", () => {
  function publish(
    init: RequestInit & { lobby?: RoomRef } = {},
  ): Request | Response {
    const lobby = init.lobby ?? conversationLobby;
    return authorizePublish(
      new Request(`http://realtime.test/parties/x/${lobby.name}`, {
        method: "POST",
        body: "{}",
        ...init,
      }),
      lobby,
      config,
    );
  }

  const bearer = { Authorization: `Bearer ${config.REALTIME_PUBLISH_SECRET}` };

  it("accepts the publish secret", () => {
    expect(publish({ headers: bearer })).toBeInstanceOf(Request);
  });

  it("strips identity headers from publishes", () => {
    const result = publish({ headers: { ...bearer, "x-md-role": "owner" } });
    expect((result as Request).headers.get("x-md-role")).toBeNull();
  });

  it("refuses a wrong secret", () => {
    expectRefused(
      publish({ headers: { Authorization: "Bearer wrong-secret" } }),
    );
    expectRefused(
      publish({
        headers: {
          Authorization: `Bearer ${config.REALTIME_PUBLISH_SECRET}x`,
        },
      }),
    );
  });

  it("refuses a missing or non-bearer Authorization header", () => {
    expectRefused(publish());
    expectRefused(
      publish({
        headers: { Authorization: config.REALTIME_PUBLISH_SECRET },
      }),
    );
    expectRefused(publish({ headers: { Authorization: "Bearer " } }));
  });

  it("refuses when no publish secret is configured", () => {
    const result = authorizePublish(
      new Request("http://realtime.test/", {
        method: "POST",
        headers: { Authorization: "Bearer " },
      }),
      conversationLobby,
      { ...config, REALTIME_PUBLISH_SECRET: "" },
    );
    expectRefused(result);
  });

  it("refuses GET with 405", () => {
    const result = authorizePublish(
      new Request("http://realtime.test/", { headers: bearer }),
      conversationLobby,
      config,
    );
    expectRefused(result, 405);
  });

  it("refuses a malformed room with 400", () => {
    expectRefused(
      publish({
        headers: bearer,
        lobby: { className: "Workspace", name: "nope" },
      }),
      400,
    );
  });
});

describe("constantTimeEqual", () => {
  it("compares UTF-8 strings", () => {
    expect(constantTimeEqual("abc", "abc")).toBe(true);
    expect(constantTimeEqual("abc", "abd")).toBe(false);
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
    expect(constantTimeEqual("", "")).toBe(true);
    expect(constantTimeEqual("é", "é")).toBe(true);
    expect(constantTimeEqual("é", "e")).toBe(false);
  });
});

describe("published events", () => {
  const message = {
    id: "0190a5b4-1111-7222-8333-444444444444",
    conversationId: CID,
    sender: "owner",
    body: "Hello",
    createdAt: "2026-12-04T10:00:00.000Z",
    authorName: "Anas",
    event: null,
  };

  it("accepts a message for the room's conversation", () => {
    const result = parsePublishedEvent(
      conversationLobby,
      JSON.stringify({ type: "message.created", conversationId: CID, message }),
    );
    expect(result.ok).toBe(true);
  });

  it("accepts a state change", () => {
    const result = parsePublishedEvent(
      conversationLobby,
      JSON.stringify({
        type: "conversation.state",
        conversationId: CID,
        state: "human",
        updatedAt: "2026-12-04T10:00:00.000Z",
      }),
    );
    expect(result.ok).toBe(true);
  });

  it("rejects an event for another conversation", () => {
    const result = parsePublishedEvent(
      conversationLobby,
      JSON.stringify({
        type: "message.created",
        conversationId: OTHER_CID,
        message: { ...message, conversationId: OTHER_CID },
      }),
    );
    expect(result).toMatchObject({ ok: false, status: 400 });
  });

  it("rejects a message whose conversation differs from the event's", () => {
    const result = parsePublishedEvent(
      conversationLobby,
      JSON.stringify({
        type: "message.created",
        conversationId: CID,
        message: { ...message, conversationId: OTHER_CID },
      }),
    );
    expect(result).toMatchObject({ ok: false, status: 400 });
  });

  it("rejects workspace events in a conversation room and vice versa", () => {
    const activity = {
      type: "conversation.activity",
      conversationId: CID,
      state: "waiting",
      lastActivityAt: "2026-12-04T10:00:00.000Z",
      latestMessage: message,
      created: false,
    };
    expect(
      parsePublishedEvent(conversationLobby, JSON.stringify(activity)),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      parsePublishedEvent(workspaceLobby, JSON.stringify(activity)).ok,
    ).toBe(true);
    expect(
      parsePublishedEvent(
        workspaceLobby,
        JSON.stringify({
          type: "message.created",
          conversationId: CID,
          message,
        }),
      ),
    ).toMatchObject({ ok: false, status: 400 });
  });

  it("rejects invalid JSON, unknown states and bad IDs", () => {
    expect(parsePublishedEvent(conversationLobby, "{").ok).toBe(false);
    expect(
      parsePublishedEvent(
        conversationLobby,
        JSON.stringify({
          type: "conversation.state",
          conversationId: CID,
          state: "open",
          updatedAt: "2026-12-04T10:00:00.000Z",
        }),
      ).ok,
    ).toBe(false);
    expect(
      parsePublishedEvent(
        conversationLobby,
        JSON.stringify({
          type: "typing",
          conversationId: CID.toUpperCase(),
          role: "owner",
          typing: true,
        }),
      ).ok,
    ).toBe(false);
  });
});

describe("browser messages", () => {
  it("accepts typing", () => {
    expect(parseClientMessage('{"type":"typing","typing":true}')).toEqual({
      type: "typing",
      typing: true,
    });
  });

  it("drops anything else", () => {
    expect(parseClientMessage("hello")).toBeNull();
    expect(parseClientMessage('{"type":"typing"}')).toBeNull();
    expect(
      parseClientMessage(
        JSON.stringify({ type: "message.created", conversationId: CID }),
      ),
    ).toBeNull();
    expect(parseClientMessage(new ArrayBuffer(4))).toBeNull();
    expect(parseClientMessage(" ".repeat(2000))).toBeNull();
  });
});
