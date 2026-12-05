"use client";

import { ORPCError } from "@orpc/client";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import type { z } from "zod";

import { useRealtimeRoom } from "@/lib/realtime/use-room";
import { client, orpc } from "@/lib/orpc/client";

/** A ticket this close to its connect deadline isn't worth trying. */
const TICKET_MARGIN_MS = 5_000;

type OwnerRoomOptions<Schema extends z.ZodType> = {
  /** Undefined: the workspace room. A conversation ID: that conversation's room. Null: no room. */
  conversationId?: string | null;
  schema: Schema;
  onEvent: (event: z.infer<Schema>) => void;
  /** Every open, the first included: resync from Postgres. */
  onOpen?: () => void;
};

/**
 * The owner's socket to a room. The room name comes from a room ticket
 * (`dashboard.realtime.ticket`): the first ticket names the room and is used
 * for the first connect; every later (re)connect mints a fresh one.
 */
export function useOwnerRoom<Schema extends z.ZodType>({
  conversationId,
  schema,
  onEvent,
  onOpen,
}: OwnerRoomOptions<Schema>) {
  const input =
    conversationId === null
      ? skipToken
      : conversationId === undefined
        ? {}
        : { conversationId };
  const { data: firstTicket } = useQuery({
    ...orpc.dashboard.realtime.ticket.queryOptions({ input }),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // Until the ticket endpoint answers, keep trying quietly.
    retry: (_, error) =>
      !(error instanceof ORPCError && error.code === "CONVERSATION_NOT_FOUND"),
    retryDelay: (attempt) => Math.min(1_000 * 2 ** attempt, 30_000),
  });
  const used = useRef<string | null>(null);

  const getToken = useCallback(async () => {
    if (
      firstTicket &&
      used.current !== firstTicket.token &&
      Date.parse(firstTicket.expiresAt) - Date.now() > TICKET_MARGIN_MS
    ) {
      used.current = firstTicket.token;
      return firstTicket.token;
    }
    const ticket = await client.dashboard.realtime.ticket(
      conversationId ? { conversationId } : {},
    );
    return ticket.token;
  }, [firstTicket, conversationId]);

  return useRealtimeRoom({
    party:
      firstTicket?.party ?? (conversationId ? "conversation" : "workspace"),
    room: conversationId === null ? null : (firstTicket?.room ?? null),
    getToken,
    schema,
    onEvent,
    onOpen,
  });
}
