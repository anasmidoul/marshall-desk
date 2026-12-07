import { z } from "zod";

import { CONVERSATION_STATES } from "./states";

/** Who wrote a message (PRD "Data model"). */
export const MESSAGE_SENDERS = ["visitor", "agent", "owner", "system"] as const;
export type MessageSender = (typeof MESSAGE_SENDERS)[number];

/** What a system message records; shown as a centered line to both sides. */
export const SYSTEM_EVENTS = [
  "waiting",
  "takeover",
  "closed",
  "handback",
] as const;
export type SystemEventKind = (typeof SYSTEM_EVENTS)[number];

/** Longest chat message (PRD "Limits"). */
export const MESSAGE_MAX_LENGTH = 4000;

export const conversationStateSchema = z.enum(CONVERSATION_STATES);

/**
 * One message as the widget, the inbox and realtime events carry it. Dates
 * are ISO strings so the same shape travels over oRPC, the OpenAPI handler
 * and the realtime Worker unchanged.
 */
export const messageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  sender: z.enum(MESSAGE_SENDERS),
  body: z.string(),
  createdAt: z.iso.datetime(),
  /** Owner messages: the owner's first name, shown to the visitor. */
  authorName: z.string().nullable(),
  /** System messages only. */
  event: z.enum(SYSTEM_EVENTS).nullable(),
  /** Agent answers: how many knowledge chunks they were grounded in (the inbox lists them). */
  chunkCount: z.number().int().min(0),
});
export type ConversationMessage = z.infer<typeof messageSchema>;
