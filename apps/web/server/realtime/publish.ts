// Publishing to the realtime Worker (ADR 0007). Only Next.js publishes: one
// HTTP POST per event to `${REALTIME_PUBLISH_URL}/parties/<party>/<room>`
// with `Authorization: Bearer ${REALTIME_PUBLISH_SECRET}`. Postgres is the
// source of truth and clients resync on reconnect, so a failed publish is
// logged and dropped, never retried and never surfaced to the caller.
import {
  conversationRoomEventSchema,
  parseRoomName,
  workspaceRoomEventSchema,
} from "@marshal-desk/shared";
import { z } from "zod";

import type { RealtimeParty, RealtimePublisher } from "../context";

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

const envSchema = z.object({
  REALTIME_PUBLISH_URL: z.url({ protocol: /^https?$/ }),
  REALTIME_PUBLISH_SECRET: z.string().min(32),
});

/** Publishes nothing: the app runs without the realtime Worker. */
export const disabledPublisher: RealtimePublisher = {
  publish: async () => {},
};

let fromEnv: { key: string; publisher: RealtimePublisher } | undefined;

/**
 * The app's publisher, built from the environment on first use (not at
 * module load, so `next build` works without it). Missing or invalid
 * settings disable publishing with one warning.
 */
export const envPublisher: RealtimePublisher = {
  publish(party, room, event) {
    const url = process.env["REALTIME_PUBLISH_URL"];
    const secret = process.env["REALTIME_PUBLISH_SECRET"];
    const key = `${url ?? ""}\u0000${secret ?? ""}`;
    if (fromEnv?.key !== key) {
      const parsed = envSchema.safeParse({
        REALTIME_PUBLISH_URL: url,
        REALTIME_PUBLISH_SECRET: secret,
      });
      if (parsed.success) {
        fromEnv = {
          key,
          publisher: createHttpPublisher({
            url: parsed.data.REALTIME_PUBLISH_URL,
            secret: parsed.data.REALTIME_PUBLISH_SECRET,
          }),
        };
      } else {
        const names = [
          ...new Set(parsed.error.issues.map((issue) => issue.path.join("."))),
        ].join(", ");
        console.warn(
          `[realtime] publishing disabled: ${names} missing or invalid (REALTIME_PUBLISH_SECRET needs 32+ characters).`,
        );
        fromEnv = { key, publisher: disabledPublisher };
      }
    }
    return fromEnv.publisher.publish(party, room, event);
  },
};
