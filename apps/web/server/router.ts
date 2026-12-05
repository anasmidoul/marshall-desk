import { createWorkspaceForOwner } from "@marshal-desk/db";
import { ORPCError } from "@orpc/server";

import { base } from "./base";
import { requireFreshVerifiedSession, requireWorkspace } from "./middleware";
import { conversationsRouter } from "./conversations";
import { knowledgeRouter } from "./knowledge";
import { realtimeRouter } from "./realtime/router";
import { settingsRouter } from "./settings";
import { widgetRouter } from "./widget/router";

// User and workspace IDs come only from the session and the membership row,
// never from input (the input schemas strip unknown keys like workspaceId).

const createWorkspace = base.onboarding.createWorkspace
  .use(requireFreshVerifiedSession)
  .handler(async ({ context, input }) =>
    createWorkspaceForOwner({
      userId: context.session.user.id,
      name: input.name,
    }),
  );

const getWorkspace = base.dashboard.workspace.get
  .use(requireWorkspace)
  .handler(async ({ context }) => {
    const workspace = await context.db.workspace.findUnique({
      where: { id: context.workspaceId },
      select: { id: true, name: true },
    });
    // The membership was just read, so this only happens if the workspace
    // was deleted in between.
    if (!workspace) throw new ORPCError("NO_WORKSPACE");
    return workspace;
  });

export const router = base.router({
  onboarding: { createWorkspace },
  dashboard: {
    workspace: { get: getWorkspace },
    ...settingsRouter,
    ...knowledgeRouter,
    ...conversationsRouter,
    ...realtimeRouter,
  },
  widget: widgetRouter,
});

export type Router = typeof router;
