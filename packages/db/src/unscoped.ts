// Unscoped Prisma access: migrations, one-off scripts and (milestone 6) the
// auto-close cron only. apps/web is forbidden from importing this entry point by
// ESLint (`no-restricted-imports`); procedures use `createWorkspaceDb` instead.
export { createPrismaClient } from "./client";
export { PrismaClient, Prisma } from "../generated/prisma/client";
