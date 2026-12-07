import type { Message } from "@marshal-desk/db";
import type { ConversationMessage } from "@marshal-desk/shared";

/** The columns `toMessage` needs; select these when reading messages. */
export const MESSAGE_SELECT = {
  id: true,
  conversationId: true,
  sender: true,
  body: true,
  createdAt: true,
  authorName: true,
  event: true,
  chunkIds: true,
} as const satisfies Partial<Record<keyof Message, true>>;

type MessageRow = Pick<Message, keyof typeof MESSAGE_SELECT>;

/** A database message as the widget, the inbox and realtime events carry it. */
export function toMessage(row: MessageRow): ConversationMessage {
  return {
    id: row.id,
    conversationId: row.conversationId,
    sender: row.sender,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    authorName: row.authorName,
    event: row.event,
    chunkCount: row.chunkIds.length,
  };
}

/** The owner's first name as visitors see it ("Sam" from "Sam Rivera"). */
export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || "Support";
}
