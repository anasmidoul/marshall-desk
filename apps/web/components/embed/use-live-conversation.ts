"use client";

import {
  conversationRoom,
  conversationRoomEventSchema,
  type ConversationMessage,
  type ConversationRoomEvent,
  type ConversationState,
} from "@marshal-desk/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { widgetOrpc, type widgetClient } from "@/lib/orpc/widget-client";
import { useStreamingReplies } from "@/lib/realtime/streaming-replies";
import { useRealtimeRoom } from "@/lib/realtime/use-room";

import type { VisitorSession, VisitorSessionState } from "./visitor-session";

// The widget's conversation room: events patch the `widget.conversation`
// cache, owner typing shows for a while, and the visitor's own typing is
// sent while they write. Postgres stays the source of truth: every open of
// the room (the first one, which may follow events published before the
// socket joined, and every reconnect, a token-expiry one included)
// refetches the conversation.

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

/** The last `conversation.state` event applied, per conversation. */
export type StateStamp = { state: ConversationState; updatedAt: string };

/**
 * State events applied in this iframe, by conversation ID. Each mutation
 * publishes from its own task, so events (and responses) can arrive out of
 * order; this is what an older one is compared against. One widget per
 * iframe, so module scope is enough.
 */
const appliedStates = new Map<string, StateStamp>();

/** True when a `conversation.state` event is older than one already applied. */
export function isStaleStateEvent(
  applied: StateStamp | undefined,
  updatedAt: string,
): boolean {
  return (
    applied !== undefined &&
    Date.parse(updatedAt) < Date.parse(applied.updatedAt)
  );
}

/** The newest `createdAt` in a response: how recent its state is. */
function asOf(data: ConversationData): number {
  return data.messages.reduce(
    (latest, message) => Math.max(latest, Date.parse(message.createdAt)),
    -Infinity,
  );
}

/**
 * A fresh response for the conversation (e.g. from `sendMessage`), keeping
 * any message that realtime delivered before it arrived, and a state from a
 * realtime event newer than the response (its newest message predates the
 * event: a state change writes its messages at or after its `updatedAt`).
 */
export function mergeConversation(
  current: ConversationData | undefined,
  fresh: ConversationData,
  applied: StateStamp | undefined = fresh.conversation
    ? appliedStates.get(fresh.conversation.id)
    : undefined,
): ConversationData {
  if (
    !current?.conversation ||
    !fresh.conversation ||
    current.conversation.id !== fresh.conversation.id
  ) {
    return fresh;
  }
  const keepEventState =
    applied !== undefined &&
    applied.state !== fresh.conversation.state &&
    Date.parse(applied.updatedAt) > asOf(fresh);
  return {
    ...fresh,
    conversation: keepEventState
      ? { ...fresh.conversation, state: applied.state }
      : fresh.conversation,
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
  const resyncConversation = useCallback(
    () =>
      void queryClient.invalidateQueries({
        queryKey: widgetOrpc.widget.conversation.queryKey(),
      }),
    [queryClient],
  );

  // The conversation's state, from the same query the widget renders.
  const { data: conversationState = null } = useQuery({
    ...widgetOrpc.widget.conversation.queryOptions(),
    enabled: conversationId !== null,
    select: (data) =>
      data.conversation?.id === conversationId ? data.conversation.state : null,
  });

  // The agent's replies being written (typing bubble, then the growing text),
  // only while the conversation is with the agent. A reply with text that
  // went quiet may have been saved without its event reaching us: refetch.
  const streaming = useStreamingReplies(conversationId, {
    active: conversationState === "agent",
    onDropped: (dropped) => {
      if (dropped.some((reply) => reply.text !== "")) resyncConversation();
    },
  });

  const onEvent = (event: ConversationRoomEvent) => {
    if (event.conversationId !== conversationId) return;
    const resync = () =>
      void queryClient.invalidateQueries({ queryKey: conversationKey });
    switch (event.type) {
      case "message.created": {
        const { message } = event;
        const current =
          queryClient.getQueryData<ConversationData>(conversationKey);
        // Already shown (e.g. from a response or an earlier delivery): no
        // second chime or count.
        const seen =
          current?.messages.some((existing) => existing.id === message.id) ??
          false;
        if (current?.conversation?.id === conversationId) {
          if (!seen) {
            queryClient.setQueryData<ConversationData>(conversationKey, {
              ...current,
              messages: addMessage(current.messages, message),
            });
          }
        } else {
          resync();
        }
        if (message.sender === "owner") setOwnerTypingFor(null);
        if (message.sender === "agent") streaming.finish(message.id);
        if (
          !seen &&
          (message.sender === "owner" || message.sender === "agent")
        ) {
          latestReply.current();
        }
        break;
      }
      case "conversation.state": {
        const applied = appliedStates.get(event.conversationId);
        if (isStaleStateEvent(applied, event.updatedAt)) break;
        appliedStates.set(event.conversationId, {
          state: event.state,
          updatedAt: event.updatedAt,
        });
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
        // Handed back: the agent may have been switched on since the
        // widget loaded, so its name, avatar and "Talk to a human" follow.
        if (event.state === "agent") {
          void queryClient.invalidateQueries({
            queryKey: widgetOrpc.widget.config.key(),
          });
        }
        break;
      }
      case "message.stream":
        streaming.apply(event);
        break;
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
    // Every open (first join and each reconnect, a token-expiry one whose
    // status never left "open" included) resyncs from Postgres.
    onOpen: resyncConversation,
  });
  const joined = room !== null && status === "open";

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
    streamingReplies: streaming.replies,
    startTyping,
    stopTyping,
  };
}

function rejectWithoutSession(): Promise<string> {
  return Promise.reject(new Error("No visitor session for realtime."));
}
