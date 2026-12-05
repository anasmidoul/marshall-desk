/**
 * MarshallDesk realtime Worker: partyserver rooms on Durable Objects.
 *
 * Rooms (see packages/shared/src/realtime.ts):
 * - `Workspace` at `/parties/workspace/<wid>`: the owner's inbox.
 * - `Conversation` at `/parties/conversation/<wid>.<cid>`: the widget and the
 *   owner's open conversation view.
 *
 * Postgres is the only source of truth. Rooms keep nothing but the alarm that
 * closes expired sockets (partyserver also writes its own `__ps_name` record).
 *
 * Connecting: the Worker checks every WebSocket upgrade before it reaches a
 * room (authorize.ts): room-name shape, `Origin` in APP_ORIGIN (one origin
 * or a comma-separated list), and a `token` query parameter that is either an
 * owner room ticket (a workspace ticket for its Workspace room, a
 * conversation ticket for that one Conversation room) or a visitor JWT (only
 * its own conversation room). The client's `_pk` connection ID is replaced
 * with a random one. Inbound `x-md-*` and `x-partykit-*` headers are
 * stripped; the verified role, subject and
 * session expiry are forwarded as `x-md-role`/`x-md-sub`/`x-md-exp` and kept
 * as connection state, which survives hibernation. An alarm closes sockets
 * whose session expired with code 4401; clients reconnect with a fresh token.
 *
 * Publishing: only Next.js publishes, with `POST /parties/<ns>/<room>` and
 * `Authorization: Bearer <REALTIME_PUBLISH_SECRET>`. The room validates the
 * event against its schema and broadcasts it.
 *
 * Browser messages: only `{ "type": "typing", "typing": boolean }` in
 * conversation rooms. Anything else is dropped silently (no close), as are
 * all browser messages in workspace rooms. The role comes from the
 * connection's verified state, never from the message. Typing is broadcast to
 * the conversation room except the sender; visitor typing is also relayed to
 * the workspace room for the inbox's "visitor is typing…" indicator. Per
 * connection, repeats within 1 s and anything beyond 2 events a second are
 * dropped (typing-gate.ts).
 *
 * Errors: partyserver sends `err.stack` to the client when a room hook
 * throws, so every hook catches its own errors, logs one line without URLs
 * or tokens, and answers with a plain 500 or closes the socket with 1011.
 *
 * Typing relay mechanism: Durable Object RPC. The Conversation room calls
 * `Workspace.relayTyping(event)` on a stub from `getServerByName`. RPC never
 * passes through the Worker's fetch handler, so it can't be reached from the
 * internet and needs no extra authentication; `relayTyping` re-validates the
 * event anyway.
 */
import {
  getServerByName,
  routePartykitRequest,
  Server,
  type Connection,
  type ConnectionContext,
  type WSMessage,
} from "partyserver";

import {
  parseRoomName,
  typingEventSchema,
  type ParsedRoom,
  type RoomClassName,
  type TypingEvent,
} from "@marshal-desk/shared";

import {
  authorizeConnect,
  authorizePublish,
  parseClientMessage,
  parsePublishedEvent,
  readIdentityHeaders,
  SESSION_EXPIRED_CLOSE_CODE,
  type SocketIdentity,
} from "./authorize";
import { TypingGate } from "./typing-gate";

/** Frankfurt area; used everywhere a room stub is created. */
const LOCATION_HINT = "weur" satisfies DurableObjectLocationHint;

type RoomConnection = Connection<SocketIdentity>;

/** One log line: the error's name and message, never a URL or token. */
function logError(where: string, error: unknown) {
  const detail =
    error instanceof Error ? `${error.name}: ${error.message}` : "unknown";
  console.error(`${where} failed (${detail})`);
}

abstract class Room extends Server<Env> {
  protected abstract readonly roomClass: RoomClassName;

  /** Typing dedupe and rate cap per connection; in memory, best effort. */
  #typingGate = new TypingGate();

  protected get room(): ParsedRoom {
    const room = parseRoomName(this.roomClass, this.name);
    if (!room) throw new Error("Invalid room name");
    return room;
  }

  override async onConnect(
    connection: Connection,
    ctx: ConnectionContext,
  ): Promise<void> {
    try {
      await this.#accept(connection, ctx);
    } catch (error) {
      logError(`${this.roomClass} onConnect`, error);
      try {
        connection.close(1011, "internal error");
      } catch {
        // Already closed.
      }
    }
  }

  async #accept(connection: Connection, ctx: ConnectionContext) {
    const identity = readIdentityHeaders(ctx.request.headers);
    // The Worker already checked all of this; refuse anything it didn't vouch for.
    if (
      !identity ||
      (identity.role === "visitor" && this.roomClass !== "Conversation")
    ) {
      connection.close(1008, "Unauthorized");
      return;
    }
    if (identity.exp * 1000 <= Date.now()) {
      connection.close(SESSION_EXPIRED_CLOSE_CODE, "session expired");
      return;
    }
    connection.setState(identity);
    await this.#scheduleExpiry(identity.exp * 1000);
  }

  override onClose(connection: Connection): void {
    this.#typingGate.forget(connection.id);
  }

  override async onAlarm(): Promise<void> {
    const now = Date.now();
    let next = Infinity;
    for (const connection of this.getConnections<SocketIdentity>()) {
      const expMs = (connection.state?.exp ?? 0) * 1000;
      if (expMs <= now) {
        connection.close(SESSION_EXPIRED_CLOSE_CODE, "session expired");
      } else {
        next = Math.min(next, expMs);
      }
    }
    // Set unconditionally: the alarm being handled may still be reported.
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next);
  }

  override async onRequest(request: Request): Promise<Response> {
    try {
      return await this.#publish(request);
    } catch (error) {
      logError(`${this.roomClass} onRequest`, error);
      return new Response("Internal error", { status: 500 });
    }
  }

  async #publish(request: Request): Promise<Response> {
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }
    const result = parsePublishedEvent(
      { className: this.roomClass, name: this.name },
      await request.text(),
    );
    if (!result.ok) {
      return new Response(result.reason, { status: result.status });
    }
    this.broadcast(JSON.stringify(result.value));
    return new Response(null, { status: 204 });
  }

  /** Closes the socket with 4401 when its session expired. */
  protected closeIfExpired(connection: RoomConnection): boolean {
    const exp = connection.state?.exp ?? 0;
    if (exp * 1000 > Date.now()) return false;
    connection.close(SESSION_EXPIRED_CLOSE_CODE, "session expired");
    return true;
  }

  /** True when this typing event should be relayed (dedupe and rate cap). */
  protected allowTyping(connectionId: string, typing: boolean): boolean {
    return this.#typingGate.allow(connectionId, typing);
  }

  async #scheduleExpiry(atMs: number): Promise<void> {
    const current = await this.ctx.storage.getAlarm();
    if (current === null || atMs < current) {
      await this.ctx.storage.setAlarm(atMs);
    }
  }
}

export class Conversation extends Room {
  static override options = { hibernate: true };
  protected readonly roomClass = "Conversation";

  override async onMessage(
    connection: Connection,
    message: WSMessage,
  ): Promise<void> {
    try {
      await this.#relayTyping(connection as RoomConnection, message);
    } catch (error) {
      logError("Conversation onMessage", error);
    }
  }

  async #relayTyping(conn: RoomConnection, message: WSMessage) {
    if (this.closeIfExpired(conn)) return;
    const role = conn.state?.role;
    if (!role) return;

    const typing = parseClientMessage(message);
    if (!typing || !this.allowTyping(conn.id, typing.typing)) return;

    const { wid, cid } = this.room;
    if (!cid) return;
    const event: TypingEvent = {
      type: "typing",
      conversationId: cid,
      role,
      typing: typing.typing,
    };
    this.broadcast(JSON.stringify(event), [conn.id]);

    if (role === "visitor") {
      try {
        const workspace = await getServerByName(this.env.Workspace, wid, {
          locationHint: LOCATION_HINT,
        });
        await workspace.relayTyping(event);
      } catch (error) {
        logError("Typing relay to workspace room", error);
      }
    }
  }
}

export class Workspace extends Room {
  static override options = { hibernate: true };
  protected readonly roomClass = "Workspace";

  /** RPC from a Conversation room: show visitor typing in the inbox. */
  async relayTyping(event: TypingEvent): Promise<void> {
    const parsed = typingEventSchema.safeParse(event);
    if (!parsed.success) return;
    this.broadcast(JSON.stringify(parsed.data));
  }

  /** Owner sockets here only receive; their messages are ignored. */
  override onMessage(connection: Connection): void {
    try {
      this.closeIfExpired(connection as RoomConnection);
    } catch (error) {
      logError("Workspace onMessage", error);
    }
  }
}

const ROOM_NAMESPACES = new Set(["conversation", "workspace"]);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      // Match routes ourselves first: partyserver logs the full URL (with the
      // token) for unknown namespaces.
      const parts = new URL(request.url).pathname.split("/").filter(Boolean);
      if (
        parts.length !== 3 ||
        parts[0] !== "parties" ||
        !ROOM_NAMESPACES.has(parts[1] ?? "")
      ) {
        return new Response("Not found", { status: 404 });
      }

      const response = await routePartykitRequest(request, env, {
        locationHint: LOCATION_HINT,
        onBeforeConnect: async (req, lobby) => {
          const result = await authorizeConnect(req, lobby, env);
          if (result instanceof Response) {
            console.warn(
              `Refused connection to ${lobby.className}: ${result.status}`,
            );
          }
          return result;
        },
        onBeforeRequest: (req, lobby) => authorizePublish(req, lobby, env),
      });
      return response ?? new Response("Not found", { status: 404 });
    } catch (error) {
      logError("Realtime request", error);
      return new Response("Internal error", { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
