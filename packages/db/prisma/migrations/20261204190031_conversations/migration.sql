-- CreateEnum
CREATE TYPE "conversation_state" AS ENUM ('agent', 'waiting', 'human', 'closed');

-- CreateEnum
CREATE TYPE "message_sender" AS ENUM ('visitor', 'agent', 'owner', 'system');

-- CreateEnum
CREATE TYPE "system_event" AS ENUM ('waiting', 'takeover', 'closed');

-- CreateTable
CREATE TABLE "visitors" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "key_hash" TEXT NOT NULL,
    "country" TEXT,
    "city" TEXT,
    "timezone" TEXT,
    "language" TEXT,
    "browser" TEXT,
    "os" TEXT,
    "page_url" TEXT,
    "referrer" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visitors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "visitor_id" UUID NOT NULL,
    "state" "conversation_state" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "last_activity_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(3),
    "last_visitor_message_at" TIMESTAMPTZ(3),
    "owner_read_at" TIMESTAMPTZ(3),

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "sender" "message_sender" NOT NULL,
    "body" TEXT NOT NULL,
    "author_user_id" TEXT,
    "author_name" TEXT,
    "event" "system_event",
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "visitors_workspace_id_key_hash_key" ON "visitors"("workspace_id", "key_hash");

-- CreateIndex
CREATE UNIQUE INDEX "visitors_workspace_id_id_key" ON "visitors"("workspace_id", "id");

-- CreateIndex
CREATE INDEX "conversations_workspace_id_state_last_activity_at_idx" ON "conversations"("workspace_id", "state", "last_activity_at");

-- CreateIndex
CREATE INDEX "conversations_visitor_id_idx" ON "conversations"("visitor_id");

-- CreateIndex
CREATE UNIQUE INDEX "conversations_workspace_id_id_key" ON "conversations"("workspace_id", "id");

-- CreateIndex
CREATE INDEX "messages_conversation_id_created_at_idx" ON "messages"("conversation_id", "created_at");

-- AddForeignKey
ALTER TABLE "visitors" ADD CONSTRAINT "visitors_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_workspace_id_visitor_id_fkey" FOREIGN KEY ("workspace_id", "visitor_id") REFERENCES "visitors"("workspace_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_workspace_id_conversation_id_fkey" FOREIGN KEY ("workspace_id", "conversation_id") REFERENCES "conversations"("workspace_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A visitor has at most one open conversation (PRD "Flow C"). Prisma can't
-- express a partial unique index, so it lives here; writing after Closed
-- starts a new conversation, which this index allows.
CREATE UNIQUE INDEX "conversations_one_open_per_visitor"
  ON "conversations" ("visitor_id")
  WHERE "state" <> 'closed';
