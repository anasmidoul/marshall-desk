"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";

import {
  createMockConversations,
  type Attachment,
  type Conversation,
  type Message,
  type SystemEvent,
} from "@/components/inbox/mock-data";

/** The URL search param that holds the open conversation. */
export const CONVERSATION_PARAM = "conversation";

export type InboxTab = "open" | "waiting" | "closed";

const newId = () => crypto.randomUUID();

function systemMessage(event: SystemEvent, createdAt: Date): Message {
  return { id: newId(), author: "system", event, createdAt };
}

/** Waiting first (it needs the owner), then newest activity first. */
export function sortConversations(conversations: Conversation[]) {
  return [...conversations].sort((a, b) => {
    const waiting =
      Number(b.state === "waiting") - Number(a.state === "waiting");
    return waiting || b.lastActivityAt.getTime() - a.lastActivityAt.getTime();
  });
}

export function inTab(conversation: Conversation, tab: InboxTab) {
  if (tab === "closed") return conversation.state === "closed";
  if (tab === "waiting") return conversation.state === "waiting";
  return conversation.state !== "closed";
}

/** Matches the visitor label, city, country or any message text. */
export function matchesSearch(conversation: Conversation, query: string) {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return true;
  const { visitor } = conversation;
  if (
    [visitor.label, visitor.country].some((value) =>
      value.toLocaleLowerCase().includes(q),
    )
  ) {
    return true;
  }
  return conversation.messages.some(
    (message) =>
      message.author !== "system" &&
      message.text.toLocaleLowerCase().includes(q),
  );
}

/**
 * The selected conversation lives in the URL (`?conversation=<id>`). It is
 * written with the native History API, which Next.js folds into its router:
 * `useSearchParams` updates without a server round trip.
 */
export function useSelectedConversationId() {
  const searchParams = useSearchParams();
  const selectedId = searchParams.get(CONVERSATION_PARAM);

  const select = useCallback(
    (id: string | null, { replace = false }: { replace?: boolean } = {}) => {
      const params = new URLSearchParams(window.location.search);
      const hadSelection = params.has(CONVERSATION_PARAM);
      if (id) params.set(CONVERSATION_PARAM, id);
      else params.delete(CONVERSATION_PARAM);
      const query = params.toString();
      const url = `${window.location.pathname}${query ? `?${query}` : ""}`;
      // Opening a conversation from the bare list adds a history entry (the
      // browser's back button returns to the list on phones); switching
      // between conversations replaces it.
      if (id && !hadSelection && !replace)
        window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    [],
  );

  return [selectedId, select] as const;
}

export type ReplyInput = { text: string; attachment: Attachment | null };

/** Mock conversation store: every action mutates local state only. */
export function useInboxConversations() {
  const [conversations, setConversations] = useState(() =>
    createMockConversations(new Date()),
  );

  const update = useCallback(
    (id: string, change: (conversation: Conversation) => Conversation) =>
      setConversations((all) =>
        all.map((conversation) =>
          conversation.id === id ? change(conversation) : conversation,
        ),
      ),
    [],
  );

  const markRead = useCallback(
    (id: string) => update(id, (c) => (c.unread ? { ...c, unread: false } : c)),
    [update],
  );

  /** Takeover: the owner replies, so the conversation moves to Human. */
  const takeOver = useCallback(
    (id: string) =>
      update(id, (c) => {
        if (c.state === "human" || c.state === "closed") return c;
        const now = new Date();
        return {
          ...c,
          state: "human",
          messages: [...c.messages, systemMessage({ type: "takeover" }, now)],
          lastActivityAt: now,
        };
      }),
    [update],
  );

  /** Hand back: Waiting or Human return to Agent; the agent waits for the visitor. */
  const handBack = useCallback(
    (id: string) =>
      update(id, (c) => {
        if (c.state !== "human" && c.state !== "waiting") return c;
        const now = new Date();
        return {
          ...c,
          state: "agent",
          messages: [...c.messages, systemMessage({ type: "hand_back" }, now)],
          lastActivityAt: now,
        };
      }),
    [update],
  );

  const close = useCallback(
    (id: string) =>
      update(id, (c) => {
        if (c.state === "closed") return c;
        const now = new Date();
        return {
          ...c,
          state: "closed",
          typing: false,
          messages: [
            ...c.messages,
            systemMessage({ type: "closed", by: "owner" }, now),
          ],
          lastActivityAt: now,
        };
      }),
    [update],
  );

  /** Sending in Agent or Waiting is a takeover: the system line comes first. */
  const sendReply = useCallback(
    (id: string, { text, attachment }: ReplyInput) =>
      update(id, (c) => {
        if (c.state === "closed") return c;
        const now = new Date();
        const messages = [...c.messages];
        if (c.state !== "human") {
          messages.push(systemMessage({ type: "takeover" }, now));
        }
        messages.push({
          id: newId(),
          author: "owner",
          text,
          attachments: attachment ? [attachment] : undefined,
          createdAt: now,
        });
        return { ...c, state: "human", messages, lastActivityAt: now };
      }),
    [update],
  );

  return { conversations, markRead, takeOver, handBack, close, sendReply };
}

export type InboxActions = Omit<
  ReturnType<typeof useInboxConversations>,
  "conversations"
>;
