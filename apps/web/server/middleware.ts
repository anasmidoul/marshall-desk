import {
  createWorkspaceDb,
  findMembershipByUserId,
  type WorkspaceDb,
} from "@marshal-desk/db";
import { ORPCError } from "@orpc/server";

import { base } from "./base";

/**
 * Onboarding: signed in with a verified email, read fresh from Neon Auth
 * (not the up-to-5-minute session cookie cache). Adds `session`.
 */
export const requireFreshVerifiedSession = base.middleware(
  async ({ context, next }) => {
    const session = await context.getSession({ fresh: true });
    if (!session) throw new ORPCError("UNAUTHORIZED");
    if (!session.user.emailVerified) {
      throw new ORPCError("EMAIL_NOT_VERIFIED");
    }
    return next({ context: { session } });
  },
);

/**
 * Dashboard: signed in, verified, and a member of a workspace. The workspace
 * comes only from the owner's membership row; procedures receive the
 * workspace-scoped client, never a raw one.
 */
export const requireWorkspace = base.middleware(async ({ context, next }) => {
  let session = await context.getSession();
  // The cached session can predate email verification: confirm before refusing.
  if (session && !session.user.emailVerified) {
    session = await context.getSession({ fresh: true });
  }
  if (!session) throw new ORPCError("UNAUTHORIZED");
  if (!session.user.emailVerified) throw new ORPCError("EMAIL_NOT_VERIFIED");

  const membership = await findMembershipByUserId(session.user.id);
  if (!membership) throw new ORPCError("NO_WORKSPACE");

  const db: WorkspaceDb = createWorkspaceDb(membership.workspaceId);
  return next({
    context: { session, workspaceId: membership.workspaceId, db },
  });
});
