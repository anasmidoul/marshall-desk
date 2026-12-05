-- CreateEnum
CREATE TYPE "knowledge_source_type" AS ENUM ('file', 'text');

-- CreateEnum
CREATE TYPE "knowledge_source_status" AS ENUM ('processing', 'ready', 'failed');

-- CreateTable
CREATE TABLE "knowledge_sources" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "type" "knowledge_source_type" NOT NULL,
    "title" TEXT NOT NULL,
    "object_key" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "content_hash" TEXT,
    "status" "knowledge_source_status" NOT NULL DEFAULT 'processing',
    "failure_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "knowledge_sources_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "knowledge_sources_workspace_id_created_at_idx" ON "knowledge_sources"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_sources_object_key_key" ON "knowledge_sources"("object_key");

-- AddForeignKey
ALTER TABLE "knowledge_sources" ADD CONSTRAINT "knowledge_sources_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
