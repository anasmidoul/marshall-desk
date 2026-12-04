import { createWorkspaceDb, type WorkspaceDb } from "@marshal-desk/db";
import { ORPCError } from "@orpc/server";

import { base } from "../base";
import { verifyVisitorToken } from "./tokens";

function unauthorized() {
  return new ORPCError("VISITOR_UNAUTHORIZED", {
    message: "Your chat session expired. Reload to continue.",
  });
}

/** `Authorization: Bearer <token>`, or null. */
function bearerToken(request: Request | undefined): string | null {
  const header = request?.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+([A-Za-z0-9._-]+)\s*$/i.exec(header);
  return match?.[1] ?? null;
}

/**
 * `widget.*` (except `config` and `session`): a current visitor JWT. The
 * workspace and conversation come only from its verified claims; input,
 * other headers and the owner's session cookie are ignored. The visitor must
 * still exist in that workspace.
 */
export const requireVisitor = base.middleware(async ({ context, next }) => {
  const token = bearerToken(context.request);
  if (!token) throw unauthorized();
  const claims = await verifyVisitorToken(token);
  if (!claims) throw unauthorized();

  const db: WorkspaceDb = createWorkspaceDb(claims.workspaceId);
  const visitor = await db.visitor.findUnique({
    where: { id: claims.visitorId },
    select: { id: true },
  });
  if (!visitor) throw unauthorized();

  return next({
    context: {
      visitorId: claims.visitorId,
      workspaceId: claims.workspaceId,
      conversationId: claims.conversationId,
      db,
    },
  });
});
