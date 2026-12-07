# MarshallDesk

Intercom-style customer support: businesses embed a chat widget, an agent answers visitors from the workspace's knowledge base, and the owner takes over when needed. pnpm monorepo, Next.js on Vercel, Neon, PartyKit on Cloudflare.

## Where to look

- **Installing, upgrading or importing a library** → [docs/TECH-STACK.md](docs/TECH-STACK.md): pinned versions and configuration. A dependency not listed there needs the user's approval, then a row in that file.
- **Product behaviour, scope, current milestone** → [PRD.md](PRD.md), the source of truth. Its Non-goals section lists what v1 deliberately leaves out.
- **Naming anything** (code, UI copy, docs) → [GLOSSARY.md](GLOSSARY.md); use its terms and steer clear of the words under _Avoid_.
- **Changing realtime, data access, the API layer or embeddings** → [docs/adr/](docs/adr/) first; superseded ADRs explain rejected paths.
- **Building or styling UI** → [docs/DESIGN.md](docs/DESIGN.md): tokens, typography, motion, and the shadcn variants to use.
- **Writing code in `apps/web`** → [apps/web/AGENTS.md](apps/web/AGENTS.md).

## Workspace

| Path | Holds |
| --- | --- |
| `apps/web` | Next.js app: dashboard, widget iframe, oRPC API, agent pipeline |
| `apps/realtime` | `partyserver` Worker on Cloudflare: `Workspace` and `Conversation` rooms ([ADR 0007](docs/adr/0007-realtime-rooms-and-owner-room-tickets.md)) |
| `packages/db` | Prisma schema, migrations, TypedSQL, client factory |
| `packages/contract` | oRPC contract: Zod schemas and routes |
| `packages/shared` | Conversation state machine, realtime event types and publisher, embedding model constant |
| `functions/ingest` | Neon Function on the `uploads` storage trigger: parses, chunks and embeds knowledge sources |

Build what the current PRD milestone needs; stubs fill in milestone by milestone.

## Commands

Run from the repo root:

- `pnpm dev` / `pnpm build`: the web app
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`: the done gate. Work is finished when all three pass (plus `pnpm build` for `apps/web` changes).
- `pnpm --filter @marshal-desk/db migrate:dev` / `generate`: Prisma
- `pnpm --filter @marshal-desk/web test`: workspace-isolation tests (Vitest, against the Development database)
- `pnpm --filter <package> add <dep>`: add a dependency to the package that uses it
- A dependency whose install script must run goes under `allowBuilds` in `pnpm-workspace.yaml`; pnpm skips install scripts otherwise.

## Workspace isolation

There is no row-level security; isolation is the server's job.

- Workspace comes only from a verified source: the owner's membership (`dashboard.*` middleware), the visitor JWT's `wid`/`cid` (`widget.*` middleware, check `aud` and `exp`), or the knowledge source row for an object key (ingestion, via `findKnowledgeSourceByObjectKey` in `packages/db`, on a request carrying Neon's `X-Neon-Trigger-Invocation-Id` header). The public widget config, the visitor-session exchange and the embed's CSP resolve the widget key with the narrow `findPublicWidgetByKey` lookup in `packages/db`. The realtime Worker takes it from the room name, checked against an owner room ticket (minted by `dashboard.realtime.ticket` after the membership check) or the visitor JWT.
- A `workspace_id` in a request body, query string or header is untrusted input.
- Procedures and the ingestion function use the workspace-scoped Prisma client (`createWorkspaceDb`). The unscoped client belongs to migrations (and the auto-close cron, when it is added).
- Raw SQL lives only in TypedSQL files in `packages/db/prisma/sql`, each taking the workspace ID as a parameter, and is called only through the scoped client's workspace-bound wrappers (`db.chunks.*`). `pnpm --filter @marshal-desk/db generate` runs `prisma generate --sql`, which needs a database URL.
- Every new procedure group gets a workspace-isolation test.
- CORS and allowed domains are product controls, not authorization.

## API

All reads and writes go through contract-first oRPC procedures (contract in `packages/contract`, implementation in `apps/web`), used from TanStack Query. Mutations are oRPC procedures; Server Actions are not used.

## Version traps

- **Prisma 7.10.1, pinned exactly.** `pnpm add prisma` alone installs the Prisma 8 RC, a different ORM. Config file is `packages/db/prisma7.config.ts`.
- **oRPC v2 beta.** Follow orpc.dev (v2 docs), not v1.orpc.dev.
- **AI SDK 7.** Older examples use v6 names (`fullStream`, `system`, `experimental_output`, `onFinish`). All model calls go to OpenAI directly ([ADR 0008](docs/adr/0008-all-model-calls-go-to-openai-directly.md)); always set the reasoning effort explicitly.
- **Next.js 16.** Read the docs bundled in `apps/web/node_modules/next/dist/docs/` before relying on remembered APIs.
- **DiceBear 9.** Keep `@dicebear/core` on 9 to match the style packages.

## Realtime

Realtime uses `partyserver` on Cloudflare Workers (+ `partysocket` client). Read the docs at https://github.com/cloudflare/partykit (package READMEs, `docs/guides`, `fixtures`). docs.partykit.io describes the old hosted platform, which is shut down; its `partykit/server` imports and `npx partykit deploy` no longer apply. Deploy with `wrangler`.

## Schema and config

- Schema changes go through Prisma Migrate in `packages/db`; anything Prisma can't express (the `vector` extension, HNSW index) goes in a custom SQL migration (`--create-only`). Migrations run on the Neon development branch before production, over `DIRECT_URL`.
- Setting up or deploying to the production database (migrations, the `app_runtime` role) → [packages/db/README.md](packages/db/README.md).
- Neon services change only through `neon.ts` + `neon deploy` (always with `--branch`: the project's default branch is production); Cloudflare through `apps/realtime/wrangler.jsonc` (the dev Worker deploys with `wrangler deploy --env dev`, see [apps/realtime/README.md](apps/realtime/README.md)).
- Prisma can't express the HNSW index on `chunks.embedding`: a generated migration that proposes `DROP INDEX "chunks_embedding_hnsw_idx"` must have that line removed.
- Neon Auth settings (sign-in methods, plugins, OAuth, trusted domains) live outside `neon.ts`, per branch: check and change them per [docs/NEON-AUTH.md](docs/NEON-AUTH.md).
- Secrets stay in platform environment settings; `.env.example` files list the variable names.
