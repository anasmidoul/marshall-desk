/**
 * The token contract between Next.js and the realtime Worker: tokens minted
 * by the web app's real code (`mintRoomTicket`, `mintVisitorToken`) go
 * through the Worker's real `authorizeConnect` (apps/realtime/src/
 * authorize.ts, free of partyserver imports, so it loads in Node).
 */
import { randomUUID } from "node:crypto";

import { conversationRoom, workspaceRoom } from "@marshal-desk/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { mintRoomTicket } from "@/server/realtime/ticket";
import { mintVisitorToken } from "@/server/widget/tokens";

import {
  authorizeConnect,
  readIdentityHeaders,
  type RealtimeConfig,
  type RoomRef,
} from "../../realtime/src/authorize";

const APP_ORIGIN = "https://app.marshaldesk.test";
const SECRET_NAMES = ["REALTIME_TICKET_SECRET", "VISITOR_JWT_SECRET"] as const;
const saved = new Map<string, string | undefined>();

let config: RealtimeConfig;

beforeAll(() => {
  // Test-only secrets, so the check doesn't depend on .env.local.
  for (const name of SECRET_NAMES) {
    saved.set(name, process.env[name]);
    process.env[name] = `${name.toLowerCase()}-contract-test-0123456789abcdef`;
  }
  config = {
    APP_ORIGIN: `https://preview.marshaldesk.test,${APP_ORIGIN}`,
    REALTIME_TICKET_SECRET: process.env["REALTIME_TICKET_SECRET"]!,
    VISITOR_JWT_SECRET: process.env["VISITOR_JWT_SECRET"]!,
    REALTIME_PUBLISH_SECRET: "unused-publish-secret-0123456789abcdef",
  };
});

afterAll(() => {
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

const WID = randomUUID();
const CID = randomUUID();
const OTHER_CID = randomUUID();

const workspaceLobby: RoomRef = {
  className: "Workspace",
  name: workspaceRoom(WID),
};
const conversationLobby = (cid: string): RoomRef => ({
  className: "Conversation",
  name: conversationRoom(WID, cid),
});

function connect(lobby: RoomRef, token: string) {
  const party = lobby.className.toLowerCase();
  const url = new URL(
    `https://realtime.marshaldesk.test/parties/${party}/${lobby.name}`,
  );
  url.searchParams.set("_pk", "client-chosen");
  url.searchParams.set("token", token);
  return authorizeConnect(
    new Request(url, {
      headers: { Upgrade: "websocket", Origin: APP_ORIGIN },
    }),
    lobby,
    config,
  );
}

function expectAccepted(result: Request | Response, role: string) {
  expect(result).toBeInstanceOf(Request);
  expect(readIdentityHeaders((result as Request).headers)?.role).toBe(role);
}

function expectRefused(result: Request | Response) {
  expect(result).toBeInstanceOf(Response);
  expect((result as Response).status).toBe(401);
}

describe("owner room tickets (mintRoomTicket → authorizeConnect)", () => {
  it("opens the workspace room with a workspace ticket", async () => {
    const { token } = await mintRoomTicket({
      userId: "user_1",
      workspaceId: WID,
    });
    expectAccepted(await connect(workspaceLobby, token), "owner");
  });

  it("doesn't open a conversation room with a workspace ticket", async () => {
    const { token } = await mintRoomTicket({
      userId: "user_1",
      workspaceId: WID,
    });
    expectRefused(await connect(conversationLobby(CID), token));
  });

  it("opens only its own conversation room with a conversation ticket", async () => {
    const { token } = await mintRoomTicket({
      userId: "user_1",
      workspaceId: WID,
      conversationId: CID,
    });
    expectAccepted(await connect(conversationLobby(CID), token), "owner");
    expectRefused(await connect(conversationLobby(OTHER_CID), token));
    expectRefused(await connect(workspaceLobby, token));
  });

  it("keeps the session within the Worker's ceiling", async () => {
    const { token } = await mintRoomTicket({
      userId: "user_1",
      workspaceId: WID,
    });
    const result = (await connect(workspaceLobby, token)) as Request;
    const identity = readIdentityHeaders(result.headers);
    const nowSeconds = Math.floor(Date.now() / 1000);
    expect(identity!.exp - nowSeconds).toBeLessThanOrEqual(5 * 60);
  });
});

describe("visitor JWTs (mintVisitorToken → authorizeConnect)", () => {
  it("opens its own conversation room", async () => {
    const { token } = await mintVisitorToken({
      visitorId: randomUUID(),
      workspaceId: WID,
      conversationId: CID,
    });
    expectAccepted(await connect(conversationLobby(CID), token), "visitor");
    expectRefused(await connect(conversationLobby(OTHER_CID), token));
  });

  it("doesn't open the workspace room", async () => {
    const { token } = await mintVisitorToken({
      visitorId: randomUUID(),
      workspaceId: WID,
      conversationId: CID,
    });
    expectRefused(await connect(workspaceLobby, token));
  });

  it("doesn't open any room before the conversation exists", async () => {
    const { token } = await mintVisitorToken({
      visitorId: randomUUID(),
      workspaceId: WID,
      conversationId: null,
    });
    expectRefused(await connect(conversationLobby(CID), token));
  });
});
