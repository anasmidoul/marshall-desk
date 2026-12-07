// dashboard.realtime.* (ADR 0007): owner room tickets. The workspace comes
// only from the owner's membership (requireWorkspace); a conversation room is
// granted only for a conversation the workspace-scoped client can see, and
// another workspace's conversation is indistinguishable from a missing one.
// A conversation ticket carries `cid` and opens only that room.
import { conversationRoom, workspaceRoom } from "@marshal-desk/shared";

import { base } from "../base";
import { requireWorkspace } from "../middleware";
import { mintRoomTicket } from "./ticket";

const ticket = base.dashboard.realtime.ticket
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const { workspaceId } = context;
    let target: { party: "workspace" | "conversation"; room: string };
    let conversationId: string | undefined;
    if (input.conversationId) {
      const conversation = await context.db.conversation.findUnique({
        where: { id: input.conversationId },
        select: { id: true },
      });
      if (!conversation) throw errors.CONVERSATION_NOT_FOUND();
      conversationId = conversation.id;
      target = {
        party: "conversation",
        room: conversationRoom(workspaceId, conversation.id),
      };
    } else {
      target = { party: "workspace", room: workspaceRoom(workspaceId) };
    }
    const { token, expiresAt } = await mintRoomTicket({
      userId: context.session.user.id,
      workspaceId,
      conversationId,
    });
    return { token, expiresAt, ...target };
  });

export const realtimeRouter = {
  realtime: { ticket },
};
