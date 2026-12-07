import type {
  KnowledgeSourceStatus,
  KnowledgeSourceType,
} from "../generated/prisma/enums";

import { getRuntimeClient } from "./client";

// The one query ingestion runs before a workspace is known: the storage
// trigger names an object key, and the knowledge source row that points at it
// says which workspace the object belongs to. Keyed only by the exact object
// key, it returns that one row; the caller then works through
// createWorkspaceDb(row.workspaceId). A key alone grants nothing: it is
// trusted only because Neon's trigger delivered it and a row names it.

export type IngestSource = {
  id: string;
  workspaceId: string;
  type: KnowledgeSourceType;
  objectKey: string;
  contentHash: string | null;
  status: KnowledgeSourceStatus;
  /**
   * Last change to the row. Repointing it at a new key bumps it, so for a
   * row that points at the delivered key this is no earlier than when it
   * started to: ingestion uses it to count transient retries from there.
   */
  updatedAt: Date;
};

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** `knowledge/<workspaceId>/<uuid>.<ext>`, as apps/web/server/knowledge.ts mints them. */
export const KNOWLEDGE_OBJECT_KEY = new RegExp(
  `^knowledge/(${UUID})/${UUID}\\.(pdf|md|markdown|txt)$`,
);

export async function findKnowledgeSourceByObjectKey(
  objectKey: string,
): Promise<IngestSource | null> {
  const match = KNOWLEDGE_OBJECT_KEY.exec(objectKey);
  if (!match) return null;
  const row = await getRuntimeClient().knowledgeSource.findUnique({
    where: { objectKey },
    select: {
      id: true,
      workspaceId: true,
      type: true,
      objectKey: true,
      contentHash: true,
      status: true,
      updatedAt: true,
    },
  });
  // The key's workspace segment must name the row's workspace: keys are
  // minted per workspace and never move between them.
  if (!row || row.workspaceId !== match[1]) return null;
  return row;
}
