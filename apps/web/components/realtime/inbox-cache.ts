/**
 * How realtime events patch the inbox's TanStack Query cache (the
 * conversation list and the open conversation's detail). Pure, so the
 * dashboard provider, the inbox and the tests share one set of rules.
 * Postgres stays the source of truth: anything these can't patch safely
 * asks for a refetch instead.
 */
import type {
  ConversationDetail,
  ConversationSummary,
} from "@marshal-desk/contract";
import type {
  ConversationActivityEvent,
  ConversationMessage,
  ConversationState,
} from "@marshal-desk/shared";

/** Inserts a message in createdAt order, once (dedupe by id). */
export function insertMessage(
  messages: ConversationMessage[],
  message: ConversationMessage,
): ConversationMessage[] {
  if (messages.some((m) => m.id === message.id)) return messages;
  const at = Date.parse(message.createdAt);
  const index = messages.findLastIndex((m) => Date.parse(m.createdAt) <= at);
  return [
    ...messages.slice(0, index + 1),
    message,
    ...messages.slice(index + 1),
  ];
}

const laterIso = (a: string, b: string) =>
  Date.parse(b) > Date.parse(a) ? b : a;

/**
 * True when `message` is newer than the conversation's latest message (by
 * createdAt, ties broken by id so the check is stable). System lines never
 * count. Each mutation publishes from its own task, so events can arrive out
 * of order: an older message must not replace the preview or count twice.
 */
export function isNewerMessage(
  latest: ConversationMessage | null | undefined,
  message: ConversationMessage,
): boolean {
  if (message.sender === "system") return false;
  if (!latest) return true;
  if (latest.id === message.id) return false;
  const at = Date.parse(message.createdAt);
  const latestAt = Date.parse(latest.createdAt);
  return at > latestAt || (at === latestAt && message.id > latest.id);
}

/** `message.created` on the open conversation. */
export function applyMessageToDetail(
  detail: ConversationDetail,
  message: ConversationMessage,
): ConversationDetail {
  if (message.conversationId !== detail.id) return detail;
  const messages = insertMessage(detail.messages, message);
  if (messages === detail.messages) return detail;
  const counted = message.sender !== "system";
  const isLatest =
    counted &&
    (!detail.latestMessage ||
      Date.parse(message.createdAt) >=
        Date.parse(detail.latestMessage.createdAt));
  return {
    ...detail,
    messages,
    latestMessage: isLatest ? message : detail.latestMessage,
    messageCount: detail.messageCount + (counted ? 1 : 0),
    lastActivityAt: laterIso(detail.lastActivityAt, message.createdAt),
  };
}

/**
 * `conversation.state` on a detail or a list entry. A state older than
 * `asOf` (by default the entry's `lastActivityAt`) is ignored: a later event
 * or the fetched row already says where the conversation is. A detail
 * passes its list entry's `lastActivityAt` (or null to skip the check):
 * `applyMessageToDetail` moves the detail's own one to its newest message,
 * which a state change writes up to a few milliseconds after its
 * `updatedAt`.
 */
export function applyState<T extends ConversationSummary>(
  conversation: T,
  state: ConversationState,
  updatedAt: string,
  asOf: string | null = conversation.lastActivityAt,
): T {
  if (conversation.state === state) return conversation;
  if (asOf !== null && Date.parse(updatedAt) < Date.parse(asOf)) {
    return conversation;
  }
  return {
    ...conversation,
    state,
    closedAt: state === "closed" ? (conversation.closedAt ?? updatedAt) : null,
  };
}

export type ActivityResult = {
  list: ConversationSummary[];
  /** The list can't be patched (a new conversation, or one it doesn't hold): refetch it. */
  refetch: boolean;
};

/**
 * `conversation.activity` on the list. `openAndFocused` is the conversation
 * the owner is reading right now in a focused tab: its new visitor messages
 * don't make it unread. Sorting stays with the inbox (Waiting first).
 */
export function applyActivityToList(
  list: ConversationSummary[],
  event: ConversationActivityEvent,
  openAndFocused: string | null,
): ActivityResult {
  const index = list.findIndex((c) => c.id === event.conversationId);
  if (event.created || index === -1) return { list, refetch: true };
  const current = list[index]!;
  const { latestMessage } = event;
  const isNew = isNewerMessage(current.latestMessage, latestMessage);
  // An activity older than what the list holds can't move its state back.
  const stale =
    Date.parse(event.lastActivityAt) < Date.parse(current.lastActivityAt);
  if (stale && !isNew) return { list, refetch: false };
  const patched: ConversationSummary = {
    ...(stale
      ? current
      : applyState(current, event.state, event.lastActivityAt)),
    lastActivityAt: laterIso(current.lastActivityAt, event.lastActivityAt),
    latestMessage: isNew ? latestMessage : current.latestMessage,
    messageCount: current.messageCount + (isNew ? 1 : 0),
    unread:
      current.unread ||
      (isNew &&
        latestMessage.sender === "visitor" &&
        event.conversationId !== openAndFocused),
  };
  const next = [...list];
  next[index] = patched;
  return { list: next, refetch: false };
}

/**
 * True when an activity means the conversation just entered Waiting: a new
 * conversation that starts there, or one the dashboard knew in another state.
 * Unknown to the dashboard (e.g. the list isn't loaded on Home), the
 * handoff's own system line ("waiting") gives it away.
 */
export function entersWaiting(
  event: ConversationActivityEvent,
  previousState: ConversationState | undefined,
): boolean {
  if (event.state !== "waiting") return false;
  if (event.created) return true;
  if (previousState !== undefined) return previousState !== "waiting";
  return (
    event.latestMessage.sender === "system" &&
    event.latestMessage.event === "waiting"
  );
}
