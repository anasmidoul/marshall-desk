// What mutations publish after their transaction commits (ADR 0007), and the
// deferred, sequential send. Workspace and conversation IDs come from the
// verified context (membership or visitor JWT) and the committed rows, never
// from input.
import {
  conversationRoom,
  workspaceRoom,
  type ConversationMessage,
  type ConversationRoomEvent,
  type ConversationState,
  type WorkspaceRoomEvent,
} from "@marshal-desk/shared";

import type { InitialContext } from "../context";

export type Publication =
  | { party: "conversation"; room: string; event: ConversationRoomEvent }
  | { party: "workspace"; room: string; event: WorkspaceRoomEvent };

export type ConversationChange = {
  workspaceId: string;
  conversationId: string;
  /** The messages the mutation created, oldest first. */
  messages: ConversationMessage[];
  /** The conversation after the commit. */
  state: ConversationState;
  lastActivityAt: string;
  /** Set when the state changed: a `conversation.state` event follows the messages. */
  stateChanged: boolean;
  /** The message the inbox row previews. */
  latestMessage: ConversationMessage;
  /** True when this mutation created the conversation. */
  created: boolean;
};

/**
 * The events for one change, in the order clients must see them: each new
 * message, then the state, to the conversation room; then one activity to
 * the workspace room.
 */
export function publicationsFor(change: ConversationChange): Publication[] {
  const { workspaceId, conversationId } = change;
  const room = conversationRoom(workspaceId, conversationId);
  const publications: Publication[] = change.messages.map((message) => ({
    party: "conversation",
    room,
    event: { type: "message.created", conversationId, message },
  }));
  if (change.stateChanged) {
    publications.push({
      party: "conversation",
      room,
      event: {
        type: "conversation.state",
        conversationId,
        state: change.state,
        updatedAt: change.lastActivityAt,
      },
    });
  }
  publications.push({
    party: "workspace",
    room: workspaceRoom(workspaceId),
    event: {
      type: "conversation.activity",
      conversationId,
      state: change.state,
      lastActivityAt: change.lastActivityAt,
      latestMessage: change.latestMessage,
      created: change.created,
    },
  });
  return publications;
}

/**
 * Schedules the publications with `context.defer`, sent one after another
 * in one task. Call it only once the transaction has committed. Nothing here
 * can fail the mutation: each publish error is logged and the next one is
 * still sent.
 */
export function publishAfterCommit(
  context: Pick<InitialContext, "defer" | "publisher">,
  publications: Publication[],
): void {
  if (publications.length === 0) return;
  const task = async () => {
    for (const { party, room, event } of publications) {
      try {
        await context.publisher.publish(party, room, event);
      } catch (error) {
        const reason = error instanceof Error ? error.name : "unknown error";
        console.error(
          `[realtime] publish ${event.type} to ${party} room failed: ${reason}`,
        );
      }
    }
  };
  try {
    context.defer(task);
  } catch (error) {
    const reason = error instanceof Error ? error.name : "unknown error";
    console.error(`[realtime] could not schedule publishing: ${reason}`);
  }
}
