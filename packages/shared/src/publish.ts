// Publishing to the realtime Worker (ADR 0007), shared by Next.js and the
// ingestion function. One HTTP POST per event to
// `${url}/parties/<party>/<room>` with `Authorization: Bearer <secret>`.
// Postgres is the source of truth and clients resync on reconnect, so a failed
// publish is logged and dropped, never retried and never surfaced to the caller.
import {
  conversationRoomEventSchema,
  parseRoomName,
  workspaceRoomEventSchema,
  type ConversationRoomEvent,
  type WorkspaceRoomEvent,
} from "./realtime";

/** The realtime Worker's parties: the inbox room and a conversation room. */
export type RealtimeParty = "workspace" | "conversation";

/** Sends one event to a realtime room. Never throws for a failed delivery. */
export type RealtimePublisher = {
  publish(
    party: RealtimeParty,
    room: string,
    event: ConversationRoomEvent | WorkspaceRoomEvent,
  ): Promise<void>;
};

const PUBLISH_TIMEOUT_MS = 3000;

const ROOM_CLASS = {
  workspace: "Workspace",
  conversation: "Conversation",
} as const satisfies Record<RealtimeParty, string>;

export type HttpPublisherOptions = {
  /** The Worker's base URL, e.g. `https://realtime.example.com`. */
  url: string;
  secret: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** One line per failure; never given the body, headers or secret. */
  logError?: (line: string) => void;
};

/**
 * The HTTP publisher. Validates each event against its room's schema before
 * sending; an invalid event, a non-2xx answer, a network error or a timeout
 * is logged as one line and swallowed.
 */
export function createHttpPublisher({
  url,
  secret,
  fetch: fetchImpl = fetch,
  timeoutMs = PUBLISH_TIMEOUT_MS,
  logError = (line) => console.error(line),
}: HttpPublisherOptions): RealtimePublisher {
  const base = url.replace(/\/+$/, "");
  return {
    async publish(party, room, event) {
      const target = `${party} room ${room}`;
      if (!parseRoomName(ROOM_CLASS[party], room)) {
        logError(`[realtime] publish skipped: invalid ${party} room name`);
        return;
      }
      const schema =
        party === "conversation"
          ? conversationRoomEventSchema
          : workspaceRoomEventSchema;
      const parsed = schema.safeParse(event);
      if (!parsed.success) {
        logError(`[realtime] publish skipped: invalid event for ${target}`);
        return;
      }
      try {
        const response = await fetchImpl(
          `${base}/parties/${party}/${encodeURIComponent(room)}`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${secret}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(parsed.data),
            signal: AbortSignal.timeout(timeoutMs),
          },
        );
        if (!response.ok) {
          logError(
            `[realtime] publish ${parsed.data.type} to ${target} failed: HTTP ${response.status}`,
          );
        }
        // Free the connection; the body is never read or logged.
        await response.body?.cancel().catch(() => {});
      } catch (error) {
        const reason = error instanceof Error ? error.name : "unknown error";
        logError(
          `[realtime] publish ${parsed.data.type} to ${target} failed: ${reason}`,
        );
      }
    },
  };
}

/** Publishes nothing: runs without the realtime Worker. */
export const disabledPublisher: RealtimePublisher = {
  publish: async () => {},
};
