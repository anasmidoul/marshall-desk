/**
 * The inbox's view of conversations: the contract's summaries and details
 * with dates parsed and a label for the anonymous visitor. Pure, so the
 * query `select`s and the components share one shape.
 */
import type {
  ConversationDetail,
  ConversationSummary,
  VisitorDetails,
} from "@marshal-desk/contract";
import type {
  ConversationMessage,
  ConversationState,
} from "@marshal-desk/shared";

import type { StreamingReply } from "@/lib/realtime/streaming-replies";

export type { ConversationState };

/** Visitor details (GLOSSARY) plus the name the inbox shows for them. */
export type Visitor = VisitorDetails & {
  /** Visitors are anonymous: "Visitor from Lyon", or "Visitor 3F2A". */
  label: string;
};

export type Message = Omit<ConversationMessage, "createdAt"> & {
  createdAt: Date;
};

export type MessageAuthor = Message["sender"];

export type Conversation = {
  id: string;
  state: ConversationState;
  visitor: Visitor;
  /** The latest visitor, agent or owner message (no system lines). */
  latestMessage: Message | null;
  unread: boolean;
  /** The visitor is typing right now; realtime (PR 3) fills it in. */
  typing: boolean;
  startedAt: Date;
  lastActivityAt: Date;
  /** Visitor, agent and owner messages. */
  messageCount: number;
  /** Full history, oldest first; null until the conversation is loaded. */
  messages: Message[] | null;
  /** The open conversation: the agent's replies being written (realtime). */
  replies?: StreamingReply[];
};

/** The workspace's agent as the owner configured it on Home. */
export type AgentProfile = {
  name: string;
  /** The uploaded avatar; the generated one (seeded by `avatarSeed`) otherwise. */
  avatarUrl: string | null;
  avatarSeed: string;
  /** PRD "Agent on and off": the switch is on and a knowledge source is Ready. */
  on: boolean;
};

/** The signed-in owner, as their replies show in the thread. */
export type OwnerProfile = {
  firstName: string;
  /** The account's photo, when the sign-in provider gives one. */
  image: string | null;
  avatarSeed: string;
};

export function visitorLabel(visitor: VisitorDetails): string {
  if (visitor.city) return `Visitor from ${visitor.city}`;
  return `Visitor ${visitor.id.replace(/-/g, "").slice(-4).toUpperCase()}`;
}

function toMessage(message: ConversationMessage): Message {
  return { ...message, createdAt: new Date(message.createdAt) };
}

export function toConversation(
  summary: ConversationSummary,
  messages: ConversationMessage[] | null = null,
): Conversation {
  return {
    id: summary.id,
    state: summary.state,
    visitor: { ...summary.visitor, label: visitorLabel(summary.visitor) },
    latestMessage: summary.latestMessage && toMessage(summary.latestMessage),
    unread: summary.unread,
    typing: false,
    startedAt: new Date(summary.startedAt),
    lastActivityAt: new Date(summary.lastActivityAt),
    messageCount: summary.messageCount,
    messages: messages && messages.map(toMessage),
  };
}

export function detailToConversation(detail: ConversationDetail): Conversation {
  return toConversation(detail, detail.messages);
}

/** A detail without its history: the list entry it replaces. */
export function toSummary(
  detail: ConversationDetail | ConversationSummary,
): ConversationSummary {
  return {
    id: detail.id,
    state: detail.state,
    visitor: detail.visitor,
    startedAt: detail.startedAt,
    lastActivityAt: detail.lastActivityAt,
    closedAt: detail.closedAt,
    latestMessage: detail.latestMessage,
    unread: detail.unread,
    messageCount: detail.messageCount,
  };
}

const byTime = (a: { createdAt: string }, b: { createdAt: string }) =>
  Date.parse(a.createdAt) - Date.parse(b.createdAt);

const later = (a: string, b: string) => (Date.parse(b) > Date.parse(a) ? b : a);

/**
 * Folds a fresh detail (an action's response) into the cached one without
 * losing what a refetch may have added meanwhile: messages are united by id,
 * activity and counts never move backwards. State and flags come from `next`.
 */
export function mergeDetail(
  current: ConversationDetail | undefined,
  next: ConversationDetail,
): ConversationDetail {
  if (!current || current.id !== next.id) return next;
  const messages = new Map(current.messages.map((m) => [m.id, m]));
  for (const message of next.messages) messages.set(message.id, message);
  return {
    ...mergeSummary(current, next),
    messages: [...messages.values()].sort(
      (a, b) => byTime(a, b) || a.id.localeCompare(b.id),
    ),
  };
}

/** Folds a fresh summary into the cached list entry; see `mergeDetail`. */
export function mergeSummary(
  current: ConversationSummary,
  next: ConversationSummary,
): ConversationSummary {
  const latestMessage =
    current.latestMessage &&
    (!next.latestMessage ||
      byTime(next.latestMessage, current.latestMessage) < 0)
      ? current.latestMessage
      : next.latestMessage;
  return {
    ...toSummary(next),
    lastActivityAt: later(current.lastActivityAt, next.lastActivityAt),
    latestMessage,
    messageCount: Math.max(current.messageCount, next.messageCount),
  };
}
