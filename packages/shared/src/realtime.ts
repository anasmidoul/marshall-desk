/**
 * Realtime contract shared by the PartyKit Worker (`apps/realtime`), the
 * Next.js publisher and the browser clients (widget and dashboard).
 *
 * Rooms:
 * - Workspace room (inbox): `/parties/workspace/<wid>`
 * - Conversation room (widget and open dashboard view):
 *   `/parties/conversation/<wid>.<cid>`
 *
 * Only Next.js publishes events (HTTP POST with the publish secret). Browsers
 * send only {@link ClientTypingMessage}.
 */
import { z } from "zod";

import { conversationStateSchema, messageSchema } from "./message";

/** Knowledge source statuses (PRD "Knowledge base"). */
export const KNOWLEDGE_SOURCE_STATUSES = [
  "processing",
  "ready",
  "failed",
] as const;

/** `aud` of the owner's room ticket, minted by Next.js for realtime only. */
export const REALTIME_AUDIENCE = "marshaldesk-realtime";

/** `aud` of the visitor JWT. */
export const VISITOR_AUDIENCE = "marshaldesk-widget";

/** Joins workspace ID and conversation ID in a conversation room name. */
export const ROOM_SEPARATOR = ".";

/** Lowercase UUID, as Postgres prints it. Other spellings are rejected. */
export const ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const idSchema = z.string().regex(ID_PATTERN, "Expected a lowercase UUID");

/** Room name of a workspace's inbox room. */
export function workspaceRoom(wid: string): string {
  return wid;
}

/** Room name of a conversation room. */
export function conversationRoom(wid: string, cid: string): string {
  return `${wid}${ROOM_SEPARATOR}${cid}`;
}

export type RoomClassName = "Conversation" | "Workspace";

export type ParsedRoom = { wid: string; cid?: string };

/**
 * Reads the workspace (and conversation) ID out of a room name for the given
 * Durable Object class. Returns null for any other shape: unknown class,
 * uppercase, extra or missing separators, empty parts, non-UUID parts.
 */
export function parseRoomName(
  className: string,
  name: string,
): ParsedRoom | null {
  if (className === "Workspace") {
    return ID_PATTERN.test(name) ? { wid: name } : null;
  }
  if (className === "Conversation") {
    const parts = name.split(ROOM_SEPARATOR);
    if (parts.length !== 2) return null;
    const [wid, cid] = parts as [string, string];
    if (!ID_PATTERN.test(wid) || !ID_PATTERN.test(cid)) return null;
    return { wid, cid };
  }
  return null;
}

/**
 * A message as it appears in realtime events: the shared message shape
 * (packages/shared/src/message.ts, also used by the oRPC contract), with
 * IDs checked as lowercase UUIDs.
 */
export const realtimeMessageSchema = messageSchema.extend({
  id: idSchema,
  conversationId: idSchema,
});
export type RealtimeMessage = z.infer<typeof realtimeMessageSchema>;

export const messageCreatedEventSchema = z.object({
  type: z.literal("message.created"),
  conversationId: idSchema,
  message: realtimeMessageSchema,
});
export type MessageCreatedEvent = z.infer<typeof messageCreatedEventSchema>;

export const conversationStateEventSchema = z.object({
  type: z.literal("conversation.state"),
  conversationId: idSchema,
  state: conversationStateSchema,
  updatedAt: z.iso.datetime({ offset: true }),
});
export type ConversationStateEvent = z.infer<
  typeof conversationStateEventSchema
>;

/** Someone started or stopped typing in a conversation. */
export const typingEventSchema = z.object({
  type: z.literal("typing"),
  conversationId: idSchema,
  role: z.enum(["visitor", "owner"]),
  typing: z.boolean(),
});
export type TypingEvent = z.infer<typeof typingEventSchema>;

/** Longest text a `message.stream` event carries (an answer is far shorter). */
export const STREAM_TEXT_MAX_LENGTH = 16_000;

/**
 * An agent reply being written. Each event carries the whole text so far and
 * a sequence number, so a client that missed one, or reconnected, catches up
 * with the next; older sequence numbers are ignored. The final message
 * arrives as `message.created` with the same `messageId` and replaces the
 * bubble. `discarded` removes the bubble: the reply was stopped (Takeover, a
 * newer visitor message, or a failure) and will not be saved. Not persisted.
 */
export const messageStreamEventSchema = z.object({
  type: z.literal("message.stream"),
  conversationId: idSchema,
  messageId: idSchema,
  seq: z.number().int().min(0),
  text: z.string().max(STREAM_TEXT_MAX_LENGTH),
  status: z.enum(["streaming", "discarded"]),
});
export type MessageStreamEvent = z.infer<typeof messageStreamEventSchema>;

/** Inbox update: a conversation got a message or changed state. */
export const conversationActivityEventSchema = z.object({
  type: z.literal("conversation.activity"),
  conversationId: idSchema,
  state: conversationStateSchema,
  lastActivityAt: z.iso.datetime({ offset: true }),
  latestMessage: realtimeMessageSchema,
  /** True when this activity created the conversation. */
  created: z.boolean(),
});
export type ConversationActivityEvent = z.infer<
  typeof conversationActivityEventSchema
>;

/**
 * A knowledge source changed status (ingestion finished or failed). Sent to
 * the workspace room by the ingestion function after its commit; the
 * dashboard refreshes its source list and the agent's on/off state.
 */
export const knowledgeSourceEventSchema = z.object({
  type: z.literal("knowledge.source"),
  sourceId: idSchema,
  status: z.enum(KNOWLEDGE_SOURCE_STATUSES),
  failureReason: z.string().max(500).nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type KnowledgeSourceEvent = z.infer<typeof knowledgeSourceEventSchema>;

/** Events delivered in a conversation room. */
export const conversationRoomEventSchema = z.discriminatedUnion("type", [
  messageCreatedEventSchema,
  messageStreamEventSchema,
  conversationStateEventSchema,
  typingEventSchema,
]);
export type ConversationRoomEvent = z.infer<typeof conversationRoomEventSchema>;

/** Events delivered in a workspace room. */
export const workspaceRoomEventSchema = z.discriminatedUnion("type", [
  conversationActivityEventSchema,
  knowledgeSourceEventSchema,
  typingEventSchema,
]);
export type WorkspaceRoomEvent = z.infer<typeof workspaceRoomEventSchema>;

/** The only message a browser may send over its socket. */
export const clientTypingMessageSchema = z.object({
  type: z.literal("typing"),
  typing: z.boolean(),
});
export type ClientTypingMessage = z.infer<typeof clientTypingMessageSchema>;
