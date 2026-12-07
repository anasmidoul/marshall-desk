// Public entry point of @marshal-desk/db. It deliberately exposes no unscoped
// PrismaClient: procedures get `createWorkspaceDb(workspaceId)` from oRPC
// middleware, and the two functions in owner.ts cover the moments before a
// workspace is known. Migrations, scripts and the auto-close cron use
// `@marshal-desk/db/unscoped`, which apps/web may not import.
export {
  createWorkspaceDb,
  WorkspaceScopeError,
  type ChunkMatch,
  type ChunkVectors,
  type NewChunk,
  type TransactionOptions,
  type WorkspaceDb,
  type WorkspaceTx,
} from "./scoped";
export {
  findKnowledgeSourceByObjectKey,
  KNOWLEDGE_OBJECT_KEY,
  type IngestSource,
} from "./knowledge";
export { toVectorLiteral, VECTOR_DIMENSIONS } from "./vector";
export {
  createWorkspaceForOwner,
  findMembershipByUserId,
  type Membership,
} from "./owner";
export { findPublicWidgetByKey, type PublicWidget } from "./widget";
export type {
  AllowedDomain,
  Chunk,
  Conversation,
  KnowledgeSource,
  Message,
  Visitor,
  Workspace,
  WorkspaceMember,
} from "../generated/prisma/client";
export {
  ConversationState,
  KnowledgeSourceStatus,
  KnowledgeSourceType,
  MessageClass,
  MessageSender,
  SystemEvent,
  WidgetColor,
  WidgetPosition,
  WorkspaceRole,
} from "../generated/prisma/enums";
