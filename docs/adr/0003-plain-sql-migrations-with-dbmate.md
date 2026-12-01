---
status: superseded by ADR-0005
---

# Plain SQL migrations with dbmate

> Superseded by [ADR 0005](0005-prisma-with-server-side-workspace-isolation.md): migrations now use Prisma Migrate, with custom SQL migrations for what Prisma can't express (the `vector` extension and the HNSW index).

Neon has no built-in schema migration tool, and its guides use Drizzle. We write migrations as plain `.sql` files in `db/migrations/` and apply them with dbmate, first to the Neon development branch, then to production. Tables, RLS policies, GRANTs, `match_chunks()` and indexes all live in these files.

## Considered options

- **Drizzle Kit for schema and migrations only.** Neon documents it, including RLS helpers, but it brings an ORM-shaped schema layer into a project that had chosen no ORM.
- **Prisma Migrate.** Same objection, with weaker RLS support.

## Consequences

- Security-critical SQL (RLS policies, GRANTs) is written and reviewed directly, with no generator in between.
- No schema diffing: every change is a hand-written migration.
