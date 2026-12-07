# @milo/db

Prisma schema, migrations, TypedSQL and the workspace-scoped client. Rules for using it: root [AGENTS.md](../../AGENTS.md) "Workspace isolation" and "Schema and config".

## Production database setup

Run once before the first production deploy, in this order, from the repo root. Each step targets the Production branch; check the host in every URL first.

1. **Schema.** With `DIRECT_URL` set to Production's direct (unpooled) URL for the owner role `neondb_owner`:
   `pnpm --filter @milo/db migrate:deploy`
2. **App role.** As the owner, over the same direct URL, run [`sql/app-role.sql`](sql/app-role.sql) (usage at the top of the file). It creates `app_runtime` with DML-only grants and revokes its access to `_prisma_migrations`, which step 1 created.
3. **Runtime URL.** Set Vercel's production `DATABASE_URL` to Production's **pooled** host (contains `-pooler`) with user `app_runtime`. Vercel's production `DIRECT_URL` is the same `app_runtime` user on the **direct** host (no `-pooler`): the build's `prisma generate --sql` uses prepared statements, which the pooler doesn't keep. The owner URL never goes to Vercel.

Create `app_runtime` only through `sql/app-role.sql`. A role made in the Neon Console or API is a member of `neon_superuser`, and the script refuses to run against one.

Later migrations: step 1 only. Default privileges grant `app_runtime` access to new tables, sequences and types. Re-run step 2 to rotate the app role's password, then update `DATABASE_URL`.

## TypedSQL and vectors

- Queries live in `prisma/sql/*.sql` (file names are the function names) and each takes the workspace ID as `$1`. They are called only through the scoped client's `db.chunks.*` wrappers in `src/scoped.ts`, which bind the workspace.
- `pnpm --filter @milo/db generate` runs `prisma generate --sql`, which connects to a database to describe the queries: `DIRECT_URL`, or the app role's `DATABASE_URL` where only that exists (a Vercel build). `postinstall` runs plain `prisma generate`, which deletes the generated `sql/` folder: run `generate` again after an install.
- The `vector` extension and the HNSW index on `chunks.embedding` are hand-written migrations. Prisma's differ doesn't know HNSW: if `migrate dev` proposes `DROP INDEX "chunks_embedding_hnsw_idx"`, delete that line from the generated migration.
