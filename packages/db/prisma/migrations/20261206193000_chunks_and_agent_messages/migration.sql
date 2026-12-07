-- CreateEnum
CREATE TYPE "message_class" AS ENUM ('on_topic', 'small_talk', 'off_topic');

-- AlterEnum
ALTER TYPE "system_event" ADD VALUE 'handback';

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "chunk_ids" UUID[] DEFAULT ARRAY[]::UUID[],
ADD COLUMN     "message_class" "message_class";

-- CreateTable
CREATE TABLE "chunks" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "embedding" vector(1536) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chunks_workspace_id_idx" ON "chunks"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "chunks_source_id_ordinal_key" ON "chunks"("source_id", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_sources_workspace_id_id_key" ON "knowledge_sources"("workspace_id", "id");

-- AddForeignKey
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_workspace_id_source_id_fkey" FOREIGN KEY ("workspace_id", "source_id") REFERENCES "knowledge_sources"("workspace_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Similarity search (prisma/sql/searchChunks.sql) orders by cosine distance.
-- HNSW is approximate and the workspace filter applies after the index scan,
-- so the search enables pgvector's iterative scan for the transaction.
-- Prisma can't express this index; it is hand-written.
CREATE INDEX "chunks_embedding_hnsw_idx" ON "chunks" USING hnsw ("embedding" vector_cosine_ops);
