"use client";

import {
  conversationRoomEventSchema,
  type ConversationRoomEvent,
} from "@marshal-desk/shared";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";

import {
  applyMessageToDetail,
  applyState,
} from "@/components/realtime/inbox-cache";
import { useDashboardRealtime } from "@/components/realtime/dashboard-realtime";
import { useOwnerRoom } from "@/components/realtime/use-owner-room";
import { orpc } from "@/lib/orpc/client";
import { useStreamingReplies } from "@/lib/realtime/streaming-replies";

/** At most one "typing" per this long while the owner keeps typing. */
const TYPING_THROTTLE_MS = 2_000;
/** The owner stopped typing after this long without a keystroke. */
const TYPING_IDLE_MS = 3_000;

/**
 * The open conversation's room: new messages and state changes patch its
 * cached detail (and the list entry's state), visitor typing feeds the
 * typing store, the agent's replies being written are kept for the thread,
 * and the owner's typing goes out. Every open of the room
 * (the first one and every reconnect) refetches the conversation from
 * Postgres.
 */
export function useConversationRoom(conversationId: string | null) {
  const queryClient = useQueryClient();
  const { typing } = useDashboardRealtime();

  const resync = useCallback(() => {
    if (!conversationId) return;
    void queryClient.invalidateQueries({
      queryKey: orpc.dashboard.conversations.get.queryKey({
        input: { id: conversationId },
      }),
    });
  }, [conversationId, queryClient]);

  // The state, from the same query as the open conversation's history.
  const { data: state = null } = useQuery({
    ...orpc.dashboard.conversations.get.queryOptions({
      input: conversationId ? { id: conversationId } : skipToken,
    }),
    refetchOnWindowFocus: false,
    select: (detail) => (detail.id === conversationId ? detail.state : null),
  });

  // Replies show only while the agent has the conversation. One with text
  // that went quiet may have been saved without its event: refetch.
  const streaming = useStreamingReplies(conversationId, {
    active: state === "agent",
    onDropped: (dropped) => {
      if (dropped.some((reply) => reply.text !== "")) resync();
    },
  });
  const { apply: applyStream, finish: finishStream } = streaming;

  const onEvent = useCallback(
    (event: ConversationRoomEvent) => {
      if (event.conversationId !== conversationId) return;
      const detailKey = orpc.dashboard.conversations.get.queryKey({
        input: { id: event.conversationId },
      });
      if (event.type === "typing") {
        if (event.role === "visitor") {
          typing.set(event.conversationId, event.typing);
        }
        return;
      }
      if (event.type === "message.stream") {
        applyStream(event);
        return;
      }
      if (event.type === "message.created") {
        if (event.message.sender === "visitor") {
          typing.set(event.conversationId, false);
        }
        if (event.message.sender === "agent") finishStream(event.message.id);
        queryClient.setQueryData(
          detailKey,
          (detail) => detail && applyMessageToDetail(detail, event.message),
        );
        return;
      }
      // Events can arrive out of order: the list entry's lastActivityAt
      // (event and row time, unlike the detail's) tells an old state.
      const listKey = orpc.dashboard.conversations.list.queryKey();
      const asOf =
        queryClient
          .getQueryData(listKey)
          ?.find((summary) => summary.id === event.conversationId)
          ?.lastActivityAt ?? null;
      queryClient.setQueryData(
        detailKey,
        (detail) =>
          detail && applyState(detail, event.state, event.updatedAt, asOf),
      );
      queryClient.setQueryData(listKey, (list) =>
        list?.map((summary) =>
          summary.id === event.conversationId
            ? applyState(summary, event.state, event.updatedAt)
            : summary,
        ),
      );
    },
    [conversationId, queryClient, typing, applyStream, finishStream],
  );

  const { sendTyping } = useOwnerRoom({
    conversationId,
    schema: conversationRoomEventSchema,
    onEvent,
    onOpen: resync,
  });

  return {
    ownerTyping: useOwnerTyping(sendTyping, conversationId),
    /** The agent's replies being written in this conversation. */
    streamingReplies: streaming.replies,
  };
}

/**
 * Owner typing for the composer: `keystroke()` on every edit sends "typing"
 * at most every 2 s, and "stopped" after 3 s idle; `stop()` on send and blur.
 */
function useOwnerTyping(
  sendTyping: (typing: boolean) => void,
  conversationId: string | null,
) {
  const state = useRef({ lastSent: 0, typing: false, idle: 0 });
  const send = useRef(sendTyping);
  useEffect(() => {
    send.current = sendTyping;
  });

  const stop = useCallback(() => {
    const current = state.current;
    window.clearTimeout(current.idle);
    if (!current.typing) return;
    current.typing = false;
    current.lastSent = 0;
    send.current(false);
  }, []);

  const keystroke = useCallback(() => {
    const current = state.current;
    const now = Date.now();
    if (!current.typing || now - current.lastSent >= TYPING_THROTTLE_MS) {
      current.typing = true;
      current.lastSent = now;
      send.current(true);
    }
    window.clearTimeout(current.idle);
    current.idle = window.setTimeout(stop, TYPING_IDLE_MS);
  }, [stop]);

  // Leaving a conversation ends typing there (the socket closes anyway).
  useEffect(() => stop, [conversationId, stop]);

  return { keystroke, stop };
}

export type OwnerTyping = ReturnType<typeof useConversationRoom>["ownerTyping"];
