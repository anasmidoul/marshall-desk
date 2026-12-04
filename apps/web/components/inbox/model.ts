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
};

/** The workspace's agent as the owner configured it on Home. */
export type AgentProfile = {
  name: string;
  /** The uploaded avatar; the generated one (seeded by `avatarSeed`) otherwise. */
  avatarUrl: string | null;
  avatarSeed: string;
  /** PRD "Agent on and off": off until knowledge sources exist (milestone 3). */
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
export function toSummary(detail: ConversationDetail): ConversationSummary {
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
