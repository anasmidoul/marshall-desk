---
status: accepted
---

# Prisma for all data access, with server-side workspace isolation

All reads and writes go through server code using Prisma 7 (pinned to 7.10.1) on Neon's WebSocket driver adapter. Prisma Migrate owns the schema; custom SQL migrations add what Prisma can't express (the `vector` extension and the HNSW index). Embeddings use an `Unsupported("vector(1536)")` column, written and searched with TypedSQL. The Neon Data API is turned off, and there is no row-level security: workspace isolation is enforced by the server. This supersedes [ADR 0002](0002-data-api-for-owners-direct-sql-for-visitors.md) and [ADR 0003](0003-plain-sql-migrations-with-dbmate.md).

## Why

- With every request handled by server code (Server Components and oRPC procedures), the Data API's main benefit, safe direct access from the browser, no longer applies.
- One data path and one query language replace the earlier split of Data API + RLS for owners and plain SQL for everyone else.
- Prisma gives typed queries, transactions, and schema-driven migrations, and it is the team's most familiar tool.
- Workspace isolation is how most multi-tenant applications work. Enforcing it in one middleware layer is simpler than keeping RLS policies, GRANTs and session settings in sync.

## Considered options

- **Data API + RLS for owners, plain SQL elsewhere** ([ADR 0002](0002-data-api-for-owners-direct-sql-for-visitors.md)). RLS backstop for the dashboard, but two data paths and no migration story.
- **Drizzle** for schema and migrations alongside the Data API. Good RLS support, but less familiar, and drizzle-orm 1.0 is still a release candidate.
- **RLS through Prisma**: a non-bypass database role plus a client extension that calls `set_config` inside a transaction per request. Keeps a database backstop, but every query becomes a transaction, it conflicts with explicit `$transaction` use, and Prisma's own example is marked not for production.
- **Prisma 8 RC.** Typed cosine search for pgvector, but it is a different ORM (no generated client, TypeScript migrations, new query API), has no Neon adapter or native HNSW index, and moving back to 7 would be a rewrite.

## Consequences

- **No database backstop.** A query that misses its workspace filter leaks data between workspaces. Mitigations:
  - oRPC middleware hands procedures only a workspace-scoped Prisma client.
  - The unscoped client is reserved for the auto-close cron and migrations.
  - Raw SQL is limited to reviewed TypedSQL files that take the workspace ID.
  - Automated workspace-isolation tests cover every procedure group.
- One application database role serves Next.js and the Neon Functions; the Neon owner role runs migrations only.
- Vector search is untyped at the column level and lives in TypedSQL; the HNSW index lives in a custom migration. A known drift issue with `Unsupported("vector")` was reported in Prisma 7.1.0; check `migrate dev` output for spurious drift.
- The `prisma` package's npm `latest` tag points at the 8.0 RC, so versions must be pinned explicitly.
- Runtime uses the pooled connection URL; migrations use the direct URL.
