-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN     "suggested_questions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "suggested_questions_basis" TEXT,
ADD COLUMN     "suggested_questions_edited" BOOLEAN NOT NULL DEFAULT false;
