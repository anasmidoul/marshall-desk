-- CreateEnum
CREATE TYPE "widget_color" AS ENUM ('blue', 'indigo', 'violet', 'pink', 'red', 'orange', 'green', 'slate');

-- CreateEnum
CREATE TYPE "widget_position" AS ENUM ('bottom-left', 'bottom-right');

-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN     "agent_avatar_key" TEXT,
ADD COLUMN     "agent_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "agent_name" TEXT,
ADD COLUMN     "greeting" TEXT,
ADD COLUMN     "widget_color" "widget_color" NOT NULL DEFAULT 'blue',
ADD COLUMN     "widget_position" "widget_position" NOT NULL DEFAULT 'bottom-right';

-- Backfill existing workspaces with the defaults new workspaces get at onboarding
-- (packages/db/src/owner.ts), then require the columns.
UPDATE "workspaces"
SET "agent_name" = left("name" || ' Assistant', 40),
    "greeting" = 'Hi! Ask me anything about ' || "name" || '.';
ALTER TABLE "workspaces" ALTER COLUMN "agent_name" SET NOT NULL,
ALTER COLUMN "greeting" SET NOT NULL;

-- CreateTable
CREATE TABLE "allowed_domains" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "hostname" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "allowed_domains_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "allowed_domains_workspace_id_hostname_key" ON "allowed_domains"("workspace_id", "hostname");

-- AddForeignKey
ALTER TABLE "allowed_domains" ADD CONSTRAINT "allowed_domains_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
