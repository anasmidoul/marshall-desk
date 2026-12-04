"use client";

import {
  conversationRoom,
  conversationRoomEventSchema,
  type ConversationMessage,
  type ConversationRoomEvent,
} from "@marshal-desk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { widgetOrpc, type widgetClient } from "@/lib/orpc/widget-client";
import { useRealtimeRoom } from "@/lib/realtime/use-room";

import type { VisitorSession, VisitorSessionState } from "./visitor-session";

// The widget's conversation room: events patch the `widget.conversation`
// cache, owner typing shows for a while, and the visitor's own typing is
// sent while they write. Postgres stays the source of truth: every open of
// the room (the first one too, which may follow events published before the
// socket joined) refetches the conversation.

export type ConversationData = Awaited<
  ReturnType<typeof widgetClient.widget.conversation>
>;

/** Owner typing hides after this long without a fresh event. */
const OWNER_TYPING_MS = 6000;
/** At most one "typing" event per this long while the visitor types. */
const TYPING_THROTTLE_MS = 2000;
/** "Stopped typing" after this long without a keystroke. */
const TYPING_IDLE_MS = 3000;

/** Adds a message once (by ID), in `createdAt` order. */
function addMessage(
  messages: ConversationMessage[],
  message: ConversationMessage,
): ConversationMessage[] {
  if (messages.some((existing) => existing.id === message.id)) return messages;
  const at = Date.parse(message.createdAt);
  let index = messages.length;
  while (index > 0 && Date.parse(messages[index - 1]!.createdAt) > at) index--;
  return [...messages.slice(0, index), message, ...messages.slice(index)];
}

/**
 * A fresh response for the conversation (e.g. from `sendMessage`), keeping
 * any message that realtime delivered before it arrived.
 */
export function mergeConversation(
  current: ConversationData | undefined,
  fresh: ConversationData,
): ConversationData {
  if (
    !current?.conversation ||
    current.conversation.id !== fresh.conversation?.id
  ) {
    return fresh;
  }
  return {
    ...fresh,
    messages: current.messages.reduce(addMessage, fresh.messages),
  };
}

type UseLiveConversationOptions = {
  session: VisitorSession | null;
  state: VisitorSessionState;
  /** An agent or owner message arrived over realtime. */
  onReply: () => void;
};

export function useLiveConversation({
  session,
  state,
  onReply,
}: UseLiveConversationOptions) {
  const queryClient = useQueryClient();
  const conversationId = state.status === "ready" ? state.conversationId : null;
  const room =
    state.status === "ready" && state.conversationId && session
      ? conversationRoom(state.workspaceId, state.conversationId)
      : null;

  // Owner typing, kept per conversation so a room switch starts clear.
  const [ownerTyping, setOwnerTyping] = useState<string | null>(null);
  const ownerTypingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setOwnerTypingFor = useCallback((id: string | null) => {
    clearTimeout(ownerTypingTimer.current);
    setOwnerTyping(id);
    if (id) {
      ownerTypingTimer.current = setTimeout(
        () => setOwnerTyping(null),
        OWNER_TYPING_MS,
      );
    }
  }, []);
  useEffect(() => () => clearTimeout(ownerTypingTimer.current), []);

  const latestReply = useRef(onReply);
  useEffect(() => {
    latestReply.current = onReply;
  });

  const conversationKey = widgetOrpc.widget.conversation.queryKey();

  const onEvent = (event: ConversationRoomEvent) => {
    if (event.conversationId !== conversationId) return;
    const resync = () =>
      void queryClient.invalidateQueries({ queryKey: conversationKey });
    switch (event.type) {
      case "message.created": {
        const { message } = event;
        const current =
          queryClient.getQueryData<ConversationData>(conversationKey);
        if (current?.conversation?.id === conversationId) {
          queryClient.setQueryData<ConversationData>(conversationKey, {
            ...current,
            messages: addMessage(current.messages, message),
          });
        } else {
          resync();
        }
        if (message.sender === "owner") setOwnerTypingFor(null);
        if (message.sender === "owner" || message.sender === "agent") {
          latestReply.current();
        }
        break;
      }
      case "conversation.state": {
        const current =
          queryClient.getQueryData<ConversationData>(conversationKey);
        if (current?.conversation?.id === conversationId) {
          queryClient.setQueryData<ConversationData>(conversationKey, {
            ...current,
            conversation: { ...current.conversation, state: event.state },
          });
        } else {
          resync();
        }
        break;
      }
      case "typing":
        if (event.role === "owner") {
          setOwnerTypingFor(event.typing ? event.conversationId : null);
        }
        break;
    }
  };

  const { status, sendTyping } = useRealtimeRoom({
    party: "conversation",
    room,
    getToken: session?.getRealtimeToken ?? rejectWithoutSession,
    schema: conversationRoomEventSchema,
    onEvent,
  });

  // Every open (first join and each reconnect) resyncs from Postgres.
  const joined = room !== null && status === "open";
  useEffect(() => {
    if (joined) {
      void queryClient.invalidateQueries({
        queryKey: widgetOrpc.widget.conversation.queryKey(),
      });
    }
  }, [joined, room, queryClient]);

  // The visitor's typing: throttled "true" while writing, "false" when idle.
  const typing = useRef<{
    sentAt: number;
    active: boolean;
    idle?: ReturnType<typeof setTimeout>;
  }>({ sentAt: 0, active: false });
  const latestSend = useRef({ sendTyping, joined });
  useEffect(() => {
    latestSend.current = { sendTyping, joined };
  });

  const stopTyping = useCallback(() => {
    const current = typing.current;
    clearTimeout(current.idle);
    if (current.active) {
      latestSend.current.sendTyping(false);
      current.active = false;
      current.sentAt = 0;
    }
  }, []);

  const startTyping = useCallback(() => {
    if (!latestSend.current.joined) return;
    const current = typing.current;
    const now = Date.now();
    if (now - current.sentAt >= TYPING_THROTTLE_MS) {
      latestSend.current.sendTyping(true);
      current.sentAt = now;
      current.active = true;
    }
    clearTimeout(current.idle);
    current.idle = setTimeout(stopTyping, TYPING_IDLE_MS);
  }, [stopTyping]);

  // Leaving a room forgets its typing state (the socket is gone with it).
  useEffect(() => {
    const current = typing.current;
    return () => {
      clearTimeout(current.idle);
      current.active = false;
      current.sentAt = 0;
    };
  }, [room]);

  return {
    status: room === null ? null : status,
    ownerTyping: ownerTyping !== null && ownerTyping === conversationId,
    startTyping,
    stopTyping,
  };
}

function rejectWithoutSession(): Promise<string> {
  return Promise.reject(new Error("No visitor session for realtime."));
}
