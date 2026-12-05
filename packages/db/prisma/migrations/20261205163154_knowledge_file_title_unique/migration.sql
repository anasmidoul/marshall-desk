-- One file source per file name in a workspace: uploading a file with the same
-- name replaces the earlier one (PRD "Knowledge base"). Prisma can't express a
-- partial unique index, so it lives here.
CREATE UNIQUE INDEX "knowledge_sources_one_file_per_title"
  ON "knowledge_sources" ("workspace_id", "title")
  WHERE "type" = 'file';
