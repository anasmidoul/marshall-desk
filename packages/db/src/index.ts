// Public entry point of @marshal-desk/db. It deliberately exposes no unscoped
// PrismaClient: procedures get `createWorkspaceDb(workspaceId)` from oRPC
// middleware, and the two functions in owner.ts cover the moments before a
// workspace is known. Migrations, scripts and the auto-close cron use
// `@marshal-desk/db/unscoped`, which apps/web may not import.
export {
  createWorkspaceDb,
  WorkspaceScopeError,
  type WorkspaceDb,
} from "./scoped";
export {
  createWorkspaceForOwner,
  findMembershipByUserId,
  type Membership,
} from "./owner";
export type {
  AllowedDomain,
  Workspace,
  WorkspaceMember,
} from "../generated/prisma/client";
export {
  WidgetColor,
  WidgetPosition,
  WorkspaceRole,
} from "../generated/prisma/enums";
