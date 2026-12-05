/**
 * Authorization for the realtime Worker, kept free of partyserver and
 * `cloudflare:*` imports so Vitest can run it in Node.
 *
 * - {@link authorizeConnect}: WebSocket upgrades (owner room ticket or
 *   visitor JWT, checked against the room name).
 * - {@link authorizePublish}: HTTP publishes from Next.js (shared secret).
 * - {@link parsePublishedEvent} / {@link parseClientMessage}: payload checks.
 */
import { decodeJwt, jwtVerify } from "jose";

import {
  conversationRoomEventSchema,
  clientTypingMessageSchema,
  parseRoomName,
  REALTIME_AUDIENCE,
  VISITOR_AUDIENCE,
  workspaceRoomEventSchema,
  type ClientTypingMessage,
  type ConversationRoomEvent,
  type ParsedRoom,
  type WorkspaceRoomEvent,
} from "@marshal-desk/shared";

/** The Worker's non-binding configuration (vars and secrets). */
export interface RealtimeConfig {
  /** Allowed `Origin`s of upgrades: one origin or a comma-separated list. */
  APP_ORIGIN: string;
  VISITOR_JWT_SECRET: string;
  REALTIME_TICKET_SECRET: string;
  REALTIME_PUBLISH_SECRET: string;
}

/** The part of a room lookup that authorization needs (partyserver's Lobby). */
export interface RoomRef {
  className: string;
  name: string;
}

export type Role = "owner" | "visitor";

/** Verified identity of a socket, kept as the connection's state. */
export interface SocketIdentity {
  role: Role;
  sub: string;
  /** Session expiry, Unix seconds. The socket is closed with 4401 after it. */
  exp: number;
}

/** Close code sent when a socket's session expires. */
export const SESSION_EXPIRED_CLOSE_CODE = 4401;

/** Upper bound on how far `sexp` may lie beyond the ticket's `exp`. */
export const MAX_SESSION_BEYOND_TICKET_SECONDS = 10 * 60;

/**
 * Inbound headers removed before a request reaches a room: `x-md-*` (the
 * identity this Worker forwards) and `x-partykit-*` (partyserver reads
 * `x-partykit-props` into `this.props`, among others).
 */
const STRIPPED_HEADER_PREFIXES = ["x-md-", "x-partykit-"];
export const IDENTITY_HEADERS = {
  role: "x-md-role",
  sub: "x-md-sub",
  exp: "x-md-exp",
} as const;

// Claims are checked by hand: zod is a dependency of @marshal-desk/shared,
// not of this package.
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

function readOwnerTicketClaims(payload: Record<string, unknown>) {
  const { sub, wid, cid, role, exp, sexp } = payload;
  if (
    !isNonEmptyString(sub) ||
    !isNonEmptyString(wid) ||
    (cid !== undefined && !isNonEmptyString(cid)) ||
    role !== "owner" ||
    !Number.isInteger(exp) ||
    !Number.isInteger(sexp)
  ) {
    return null;
  }
  return {
    sub,
    wid,
    cid: cid as string | undefined,
    exp: exp as number,
    sexp: sexp as number,
  };
}

function readVisitorClaims(payload: Record<string, unknown>) {
  const { sub, wid, cid, scope, exp } = payload;
  if (
    !isNonEmptyString(sub) ||
    !isNonEmptyString(wid) ||
    typeof cid !== "string" ||
    !Array.isArray(scope) ||
    !Number.isInteger(exp)
  ) {
    return null;
  }
  return { sub, wid, cid, scope: scope as unknown[], exp: exp as number };
}

export type Result<T> =
  { ok: true; value: T } | { ok: false; status: number; reason: string };

const fail = (status: number, reason: string) =>
  ({ ok: false, status, reason }) as const;

/**
 * Removes every `x-md-*` and `x-partykit-*` header so callers can't forge an
 * identity or partyserver's room props.
 */
export function stripIdentityHeaders(headers: Headers): Headers {
  const clean = new Headers(headers);
  const names: string[] = [];
  clean.forEach((_value, name) => names.push(name));
  for (const name of names) {
    const lower = name.toLowerCase();
    if (STRIPPED_HEADER_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
      clean.delete(name);
    }
  }
  return clean;
}

function normalizeOrigin(value: string): string | null {
  try {
    const { origin } = new URL(value);
    return origin === "null" ? null : origin;
  } catch {
    return null;
  }
}

/**
 * The allowed origins from APP_ORIGIN: one origin or a comma-separated list
 * (production plus a preview domain, for example). Entries that aren't
 * absolute URLs are ignored.
 */
export function parseAllowedOrigins(value: string | undefined): Set<string> {
  const origins = new Set<string>();
  for (const entry of (value ?? "").split(",")) {
    const trimmed = entry.trim();
    const origin = trimmed ? normalizeOrigin(trimmed) : null;
    if (origin) origins.add(origin);
  }
  return origins;
}

function secretKey(secret: string): Uint8Array {
  if (!secret) throw new Error("Realtime secret is not configured");
  return new TextEncoder().encode(secret);
}

/**
 * Verifies a token for a room. The audience (read before verification) only
 * picks which secret to try; the signature must then verify with that secret
 * and that audience.
 */
export async function verifyRoomToken(
  token: string,
  room: ParsedRoom & RoomRef,
  config: RealtimeConfig,
  now: Date = new Date(),
): Promise<Result<SocketIdentity>> {
  let unverifiedAud: unknown;
  try {
    unverifiedAud = decodeJwt(token).aud;
  } catch {
    return fail(401, "malformed token");
  }
  const nowSeconds = Math.floor(now.getTime() / 1000);

  if (unverifiedAud === REALTIME_AUDIENCE) {
    let payload: Record<string, unknown>;
    try {
      ({ payload } = await jwtVerify(
        token,
        secretKey(config.REALTIME_TICKET_SECRET),
        {
          algorithms: ["HS256"],
          audience: REALTIME_AUDIENCE,
          requiredClaims: ["exp", "sub"],
          currentDate: now,
        },
      ));
    } catch {
      return fail(401, "invalid ticket");
    }
    const claims = readOwnerTicketClaims(payload);
    if (!claims) return fail(401, "invalid ticket claims");
    const { sub, wid, cid, exp, sexp } = claims;
    if (wid !== room.wid) return fail(401, "ticket for another workspace");
    // Workspace tickets (no cid) open only the Workspace room; conversation
    // tickets only their own Conversation room.
    if (room.className === "Workspace" && cid !== undefined) {
      return fail(401, "conversation ticket on a workspace room");
    }
    if (room.className === "Conversation" && cid !== room.cid) {
      return fail(401, "ticket for another conversation");
    }
    if (sexp <= nowSeconds || sexp > exp + MAX_SESSION_BEYOND_TICKET_SECONDS) {
      return fail(401, "invalid session expiry");
    }
    return { ok: true, value: { role: "owner", sub, exp: sexp } };
  }

  if (unverifiedAud === VISITOR_AUDIENCE) {
    if (room.className !== "Conversation") {
      return fail(401, "visitor token on a non-conversation room");
    }
    let payload: Record<string, unknown>;
    try {
      ({ payload } = await jwtVerify(
        token,
        secretKey(config.VISITOR_JWT_SECRET),
        {
          algorithms: ["HS256"],
          audience: VISITOR_AUDIENCE,
          requiredClaims: ["exp", "sub"],
          currentDate: now,
        },
      ));
    } catch {
      return fail(401, "invalid visitor token");
    }
    const claims = readVisitorClaims(payload);
    if (!claims) return fail(401, "invalid visitor claims");
    const { sub, wid, cid, scope, exp } = claims;
    if (!scope.includes("conversation:read")) return fail(401, "missing scope");
    if (wid !== room.wid) return fail(401, "token for another workspace");
    if (!cid || cid !== room.cid) {
      return fail(401, "token for another conversation");
    }
    return { ok: true, value: { role: "visitor", sub, exp } };
  }

  return fail(401, "unknown audience");
}

/**
 * Checks a WebSocket upgrade. Returns the request to forward to the room
 * (identity headers set from verified claims, token removed from the URL),
 * or the error response.
 */
export async function authorizeConnect(
  req: Request,
  lobby: RoomRef,
  config: RealtimeConfig,
  now: Date = new Date(),
): Promise<Request | Response> {
  try {
    const headers = stripIdentityHeaders(req.headers);
    const room = parseRoomName(lobby.className, lobby.name);
    if (!room) return new Response("Invalid room", { status: 400 });

    const origin = req.headers.get("Origin");
    if (!origin || !parseAllowedOrigins(config.APP_ORIGIN).has(origin)) {
      return new Response("Forbidden origin", { status: 403 });
    }

    const url = new URL(req.url);
    const token = url.searchParams.get("token");
    if (!token) return new Response("Unauthorized", { status: 401 });

    const result = await verifyRoomToken(
      token,
      // Not `...lobby`: spreading partyserver's Lobby reads its deprecated
      // `party` getter.
      { ...room, className: lobby.className, name: lobby.name },
      config,
      now,
    );
    if (!result.ok) return new Response("Unauthorized", { status: 401 });

    headers.set(IDENTITY_HEADERS.role, result.value.role);
    headers.set(IDENTITY_HEADERS.sub, result.value.sub);
    headers.set(IDENTITY_HEADERS.exp, String(result.value.exp));
    // Keep the token out of the room: partyserver stores the upgrade URL in
    // the socket attachment.
    url.searchParams.delete("token");
    // partyserver takes the connection ID from `_pk`; never let the client
    // choose it.
    url.searchParams.set("_pk", crypto.randomUUID());
    return new Request(url.toString(), { method: req.method, headers });
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }
}

/** Reads the identity the Worker forwarded to the room; null if absent. */
export function readIdentityHeaders(headers: Headers): SocketIdentity | null {
  const role = headers.get(IDENTITY_HEADERS.role);
  const sub = headers.get(IDENTITY_HEADERS.sub);
  const exp = Number(headers.get(IDENTITY_HEADERS.exp));
  if (role !== "owner" && role !== "visitor") return null;
  if (!sub || !Number.isInteger(exp) || exp <= 0) return null;
  return { role, sub, exp };
}

/**
 * Compares two strings over their UTF-8 bytes in time that depends only on
 * their lengths.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  const length = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < length; i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Checks a publish from Next.js: POST, `Authorization: Bearer <secret>`, and
 * a well-formed room name. Returns the request to forward or the error.
 */
export function authorizePublish(
  req: Request,
  lobby: RoomRef,
  config: RealtimeConfig,
): Request | Response {
  if (req.method !== "POST") {
    return new Response("Method not allowed", {
      status: 405,
      headers: { Allow: "POST" },
    });
  }
  const header = req.headers.get("Authorization") ?? "";
  const match = /^Bearer (.+)$/.exec(header);
  if (
    !match?.[1] ||
    !config.REALTIME_PUBLISH_SECRET ||
    !constantTimeEqual(match[1], config.REALTIME_PUBLISH_SECRET)
  ) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!parseRoomName(lobby.className, lobby.name)) {
    return new Response("Invalid room", { status: 400 });
  }
  return new Request(req, { headers: stripIdentityHeaders(req.headers) });
}

/** Largest publish body accepted, in characters. */
export const MAX_PUBLISH_BODY = 256 * 1024;

/**
 * Validates a published event for a room: the schema of the room's class,
 * and IDs consistent with the room and with each other.
 */
export function parsePublishedEvent(
  room: RoomRef,
  body: string,
): Result<ConversationRoomEvent | WorkspaceRoomEvent> {
  const parsedRoom = parseRoomName(room.className, room.name);
  if (!parsedRoom) return fail(400, "invalid room");
  if (body.length > MAX_PUBLISH_BODY) return fail(413, "body too large");

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return fail(400, "invalid JSON");
  }

  if (room.className === "Conversation") {
    const event = conversationRoomEventSchema.safeParse(json);
    if (!event.success) return fail(400, "invalid conversation room event");
    if (event.data.conversationId !== parsedRoom.cid) {
      return fail(400, "event for another conversation");
    }
    if (
      event.data.type === "message.created" &&
      event.data.message.conversationId !== event.data.conversationId
    ) {
      return fail(400, "message for another conversation");
    }
    return { ok: true, value: event.data };
  }

  const event = workspaceRoomEventSchema.safeParse(json);
  if (!event.success) return fail(400, "invalid workspace room event");
  if (
    event.data.type === "conversation.activity" &&
    event.data.latestMessage.conversationId !== event.data.conversationId
  ) {
    return fail(400, "message for another conversation");
  }
  return { ok: true, value: event.data };
}

/** Largest browser message accepted, in characters. */
const MAX_CLIENT_MESSAGE = 1024;

/**
 * Parses a browser message. Only `{ type: "typing", typing }` is accepted;
 * anything else (binary, oversized, invalid JSON, other shapes) yields null
 * and is dropped.
 */
export function parseClientMessage(
  message: string | ArrayBuffer | ArrayBufferView,
): ClientTypingMessage | null {
  if (typeof message !== "string" || message.length > MAX_CLIENT_MESSAGE) {
    return null;
  }
  try {
    const parsed = clientTypingMessageSchema.safeParse(JSON.parse(message));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
