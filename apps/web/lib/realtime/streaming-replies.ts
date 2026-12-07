"use client";

import type { MessageStreamEvent } from "@marshal-desk/shared";
import { useCallback, useEffect, useRef, useState } from "react";

// The agent's replies being written, from `message.stream` events. Shared by
// the widget and the inbox's open conversation. Each event carries the whole
// text so far; an event with a lower `seq` than one already seen for that
// message is ignored. `discarded` removes the bubble, and so does the saved
// message (`message.created` with the same ID): the caller filters out
// replies whose ID is already in its messages, so the bubble and the saved
// message never show together. A bubble that hears nothing for a while (a
// missed `discarded` or final message, a reconnect) is dropped and reported
// through `onDropped`, so the caller can refetch the conversation: the reply
// may have been saved while its `message.created` was lost.
//
// Replies show only while the conversation is with the agent (`active`):
// leaving Agent (Handoff, Takeover, Close) clears them. A Handoff after text
// saves that text under the bubble's ID (`message.created`) before the state
// changes, so the saved message has already taken the bubble's place.

/**
 * A streaming reply with no event for this long is dropped. Above the agent
 * pipeline's deadline (`DEFAULT_TIMINGS.deadlineMs`, 50 s, in
 * server/agent/pipeline.ts) so a typing bubble isn't swept before its first
 * words.
 */
export const STREAM_STALE_MS = 60_000;
/** How often stale replies are looked for. */
const SWEEP_MS = 5_000;
/** Finished message IDs remembered per conversation (late events are ignored). */
const FINISHED_LIMIT = 100;

export type StreamingReply = {
  messageId: string;
  seq: number;
  /** The text so far; empty while the agent is still thinking ("is typing"). */
  text: string;
  /** When the first event arrived: where the reply sits among the messages. */
  startedAt: number;
  /** When the latest event arrived. */
  lastEventAt: number;
};

export type StreamStore = {
  /** The conversation these replies belong to. */
  key: string | null;
  replies: StreamingReply[];
};

/** Applies one stream event to the replies (pure; exported for tests). */
export function applyStreamEvent(
  replies: StreamingReply[],
  event: Pick<MessageStreamEvent, "messageId" | "seq" | "text" | "status">,
  now: number,
): StreamingReply[] {
  const index = replies.findIndex(
    (reply) => reply.messageId === event.messageId,
  );
  const existing = index === -1 ? undefined : replies[index]!;
  if (existing && event.seq < existing.seq) return replies;
  if (event.status === "discarded") {
    return existing
      ? replies.filter((reply) => reply.messageId !== event.messageId)
      : replies;
  }
  const next: StreamingReply = {
    messageId: event.messageId,
    seq: event.seq,
    text: event.text,
    startedAt: existing?.startedAt ?? now,
    lastEventAt: now,
  };
  return existing
    ? replies.map((reply, i) => (i === index ? next : reply))
    : [...replies, next];
}

/**
 * Applies an event for conversation `key` to the store (pure; exported for
 * tests): replies kept for another conversation are dropped first.
 */
export function applyToStore(
  store: StreamStore,
  key: string | null,
  event: Pick<MessageStreamEvent, "messageId" | "seq" | "text" | "status">,
  now: number,
): StreamStore {
  return {
    key,
    replies: applyStreamEvent(
      store.key === key ? store.replies : [],
      event,
      now,
    ),
  };
}

/**
 * The conversation left Agent: the store empties, and the replies of `key`
 * that had text are returned as dropped (pure; exported for tests).
 */
export function leaveAgent(
  store: StreamStore,
  key: string | null,
): { store: StreamStore; dropped: StreamingReply[] } {
  const dropped =
    store.key === key ? store.replies.filter((reply) => reply.text !== "") : [];
  return { store: { key, replies: [] }, dropped };
}

/**
 * Splits replies into those still live and those with no event since
 * `cutoff` (pure; exported for tests).
 */
export function sweepStale(
  replies: StreamingReply[],
  cutoff: number,
): { kept: StreamingReply[]; dropped: StreamingReply[] } {
  const dropped = replies.filter((reply) => reply.lastEventAt < cutoff);
  if (dropped.length === 0) return { kept: replies, dropped };
  return {
    kept: replies.filter((reply) => reply.lastEventAt >= cutoff),
    dropped,
  };
}

type StreamingRepliesOptions = {
  /** The conversation is with the agent: replies show only then. */
  active: boolean;
  /**
   * Replies dropped without their saved message: by the sweep (no event for
   * `STREAM_STALE_MS`), or, those with text, on leaving Agent.
   */
  onDropped?: (dropped: StreamingReply[]) => void;
};

/**
 * Streaming replies for one conversation (`key`; null with none). `apply`
 * takes a `message.stream` event, `finish` a saved message's ID. Switching
 * conversation, or leaving Agent, starts empty.
 */
export function useStreamingReplies(
  key: string | null,
  { active, onDropped }: StreamingRepliesOptions,
) {
  const [store, setStore] = useState<StreamStore>({ key, replies: [] });
  // Leaving Agent clears the replies (adjusted during render, so a stale
  // bubble never paints after the state change). Those with text are
  // reported from an effect below: a Handoff's saved text whose
  // `message.created` was lost is refetched.
  const [wasActive, setWasActive] = useState(active);
  const [leftWithText, setLeftWithText] = useState<StreamingReply[]>(NONE);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active && store.replies.length > 0) {
      const left = leaveAgent(store, key);
      setStore(left.store);
      if (left.dropped.length > 0) setLeftWithText(left.dropped);
    }
  }
  const latest = useRef({ active, onDropped, store });
  useEffect(() => {
    latest.current = { active, onDropped, store };
  });
  useEffect(() => {
    if (leftWithText.length > 0) latest.current.onDropped?.(leftWithText);
  }, [leftWithText]);
  const finished = useRef<{ key: string | null; ids: Set<string> }>({
    key,
    ids: new Set(),
  });

  const finishedIds = useCallback(() => {
    if (finished.current.key !== key) {
      finished.current = { key, ids: new Set() };
    }
    return finished.current.ids;
  }, [key]);

  const apply = useCallback(
    (event: MessageStreamEvent) => {
      // Not with the agent (any more): a late event of a stopped run.
      if (!latest.current.active) return;
      if (!admitStreamEvent(finishedIds(), event)) return;
      const now = Date.now();
      setStore((current) => applyToStore(current, key, event, now));
    },
    [key, finishedIds],
  );

  const finish = useCallback(
    (messageId: string) => {
      remember(finishedIds(), messageId);
      setStore((current) =>
        current.key === key &&
        current.replies.some((reply) => reply.messageId === messageId)
          ? {
              key,
              replies: current.replies.filter(
                (reply) => reply.messageId !== messageId,
              ),
            }
          : current,
      );
    },
    [key, finishedIds],
  );

  const replies = active && store.key === key ? store.replies : NONE;
  const streaming = replies.length > 0;

  // Drop replies that went quiet, and report them.
  useEffect(() => {
    if (!streaming) return;
    const timer = window.setInterval(() => {
      const { store: current, onDropped: report } = latest.current;
      const { dropped } = sweepStale(
        current.replies,
        Date.now() - STREAM_STALE_MS,
      );
      if (dropped.length === 0) return;
      const ids = new Set(dropped.map((reply) => reply.messageId));
      setStore((now) => ({
        ...now,
        replies: now.replies.filter((reply) => !ids.has(reply.messageId)),
      }));
      report?.(dropped);
    }, SWEEP_MS);
    return () => window.clearInterval(timer);
  }, [streaming]);

  return { replies, apply, finish };
}

const NONE: StreamingReply[] = [];

/**
 * False for an event of a reply already finished (saved or discarded); a
 * `discarded` event finishes its reply (pure but for `finished`; exported for
 * tests).
 */
export function admitStreamEvent(
  finished: Set<string>,
  event: Pick<MessageStreamEvent, "messageId" | "status">,
): boolean {
  if (finished.has(event.messageId)) return false;
  if (event.status === "discarded") remember(finished, event.messageId);
  return true;
}

/** Marks a reply finished, forgetting the oldest past `FINISHED_LIMIT`. */
export function remember(ids: Set<string>, id: string) {
  ids.add(id);
  if (ids.size > FINISHED_LIMIT) {
    const oldest = ids.values().next().value;
    if (oldest !== undefined) ids.delete(oldest);
  }
}

/** The replies not yet saved: a saved message with the same ID replaces its bubble. */
export function unsavedReplies(
  replies: StreamingReply[],
  messages: readonly { id: string }[] | null | undefined,
): StreamingReply[] {
  if (replies.length === 0 || !messages?.length) return replies;
  const saved = new Set(messages.map((message) => message.id));
  return replies.filter((reply) => !saved.has(reply.messageId));
}
