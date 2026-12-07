"use client";

import usePartySocket from "partysocket/react";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";

import { publicEnv } from "@/lib/public-env";

// One realtime room over partysocket (ADR 0007). The dashboard joins the
// workspace room (inbox, notifications) and the open conversation's room; the
// widget joins its conversation room. Postgres is the only source of truth:
// events patch the TanStack Query cache, and every open (the first one too:
// events published before the socket joined are lost) calls `onOpen` so the
// caller can invalidate and resync.

/** "offline": realtime isn't configured (no NEXT_PUBLIC_REALTIME_HOST). */
/** Close code the Worker uses when a socket's session (token) expires. */
const SESSION_EXPIRED = 4401;

export type RoomStatus = "connecting" | "open" | "reconnecting" | "offline";

type UseRoomOptions<Schema extends z.ZodType> = {
  party: "workspace" | "conversation";
  /** Null while there is no room to join (e.g. the widget before its first message). */
  room: string | null;
  /**
   * Fetches a fresh token for every (re)connect: an owner room ticket, or
   * the visitor JWT. It must reject with a real `Error` (partysocket 1.3.0
   * issue #434 leaves the socket stuck on any other rejection value).
   */
  getToken: () => Promise<string>;
  /** Validates every incoming event; anything that doesn't parse is ignored. */
  schema: Schema;
  onEvent: (event: z.infer<Schema>) => void;
  /**
   * Called on every open, the first and a token-expiry reconnect included:
   * resync from Postgres here (the status stays "open" across that reconnect).
   */
  onOpen?: () => void;
};

export function useRealtimeRoom<Schema extends z.ZodType>({
  party,
  room,
  getToken,
  schema,
  onEvent,
  onOpen,
}: UseRoomOptions<Schema>) {
  const host = publicEnv.realtimeHost;
  // Status is kept per room, so joining another room starts at "connecting".
  const [state, setState] = useState<{
    room: string | null;
    status: RoomStatus;
  }>({ room, status: "connecting" });
  const status: RoomStatus =
    host === null
      ? "offline"
      : state.room === room
        ? state.status
        : "connecting";
  // The room that has opened at least once (a later close is a reconnect).
  const openedRoom = useRef<string | null>(null);
  // Latest callbacks without rebuilding the socket on every render.
  const latest = useRef({ getToken, schema, onEvent, onOpen });
  useEffect(() => {
    latest.current = { getToken, schema, onEvent, onOpen };
  });

  const enabled = room !== null && host !== null;
  const socketRef = useRef<{ reconnect: () => void } | null>(null);
  const socket = usePartySocket({
    host: enabled ? host : "localhost",
    party,
    room: room ?? "none",
    enabled,
    query: async () => {
      try {
        return { token: await latest.current.getToken() };
      } catch (error) {
        throw error instanceof Error
          ? error
          : new Error("Couldn't get a realtime token.");
      }
    },
    onOpen() {
      setState({ room, status: "open" });
      openedRoom.current = room;
      latest.current.onOpen?.();
    },
    onClose(event: CloseEvent) {
      // 4401: the Worker ended the socket's session (token expiry). That's
      // routine, not an outage: reconnect at once with a fresh token instead
      // of waiting out partysocket's backoff, and keep the status "open".
      // The status doesn't change, so callers must resync in `onOpen` (it
      // runs again when the new socket opens), not on a status change.
      if (event.code === SESSION_EXPIRED && openedRoom.current === room) {
        socketRef.current?.reconnect();
        return;
      }
      setState({
        room,
        status: openedRoom.current === room ? "reconnecting" : "connecting",
      });
    },
    onMessage(event: MessageEvent) {
      if (typeof event.data !== "string") return;
      let data: unknown;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      const parsed = latest.current.schema.safeParse(data);
      if (parsed.success) latest.current.onEvent(parsed.data);
    },
  });

  useEffect(() => {
    socketRef.current = socket;
  }, [socket]);

  /** Browsers send only typing events; the Worker authorizes them by role. */
  function sendTyping(typing: boolean) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: "typing", typing }));
    }
  }

  return { status, sendTyping };
}
