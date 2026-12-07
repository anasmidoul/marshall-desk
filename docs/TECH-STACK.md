# MarshallDesk tech stack

The single reference for which technologies MarshallDesk uses, at which versions, and how they are configured. Product scope and architecture decisions live in [PRD.md](../PRD.md); the reasons behind major choices live in [adr/](adr/).

Versions were checked against the npm registry on 2026-11-24. "Pinned" means install that exact version or tag explicitly, because the default `latest` tag would install something else.

## Runtime and tooling

| Concern | Choice | Notes |
| --- | --- | --- |
| Node.js | 24 | Matches Neon Functions (Node 24); AI SDK v7 requires Node 22 or later |
| Package manager | pnpm workspaces | No Turborepo |
| Language | TypeScript, strict mode | |
| Validation | Zod 4 | Every trust boundary: oRPC contracts, forms, env vars, PartyKit messages |
| Lint and format | ESLint + Prettier | `next lint` was removed in Next.js 16; run ESLint directly. No Biome |
| Tests | Vitest | Only the conversation state machine and workspace isolation. Agent quality is checked by the manual evaluation (see AI) |
| Env loading | `dotenv` | `packages/db` loads `.env` for the Prisma CLI; `apps/web` (devDependency) loads `.env.local` for Vitest |

## Web app

| Concern | Choice | Notes |
| --- | --- | --- |
| Framework | Next.js 16 (16.4.x), App Router | No `src/` directory. Turbopack is the default bundler. `middleware.ts` is now `proxy.ts`; `params`, `cookies()` and `headers()` are async |
| UI | React 19.2, Tailwind CSS v4, shadcn/ui (CLI) | |
| Fonts | Geist, Geist Pixel, Geist Mono via `next/font/google` | Self-hosted at build time; no external font requests. See [DESIGN.md](DESIGN.md) typography |
| Forms | React Hook Form + Zod | |
| Theme | `next-themes` 0.4.x | Light, dark and system themes via the `.dark` class, per the shadcn dark-mode guide |
| One-time code input | `input-otp` 1.5.x | Underlies shadcn's `InputOTP` (`components/ui/input-otp.tsx`) |
| Resizable panes | `react-resizable-panels` 4.x | Underlies shadcn's `Resizable` (`components/ui/resizable.tsx`); the inbox's three panes. v4 API: `Group` / `Panel` / `Separator` |
| Markdown | Streamdown 2.8.x | Renders streamed agent replies and owner messages. Needs `@source "../node_modules/streamdown/dist/*.js";` in the main CSS file |
| Syntax highlighting | `shiki` 4.x | The install snippet. Fine-grained bundle: `shiki/core`, the JavaScript regex engine (no WASM), only the grammar and theme in use |
| Server state | TanStack Query 5 (5.108.x) | Server Components prefetch with `queryClient.query(...)` + `HydrationBoundary`; clients use `useQuery` / `useSuspenseQuery` / `useMutation`. See the "Advanced Server Rendering" guide |
| API | oRPC v2, **pinned to the `beta` tag** (2.0.0-beta.x) | Contract-first (`@orpc/contract` → `implement`). `packages/contract` also depends on `@orpc/openapi` for the `.route()` extension it imports. `RPCHandler` at `/api/rpc`, `OpenAPIHandler` at `/api/v1`, spec at `/api/v1/openapi.json`. TanStack Query via `@orpc/tanstack-query`. Use the v2 docs at orpc.dev, not v1.orpc.dev; v2 says not to use `server-only` in the server-client file |
| Widget loader | Plain TypeScript bundled with `esbuild` 0.28.x (devDependency of `apps/web`) | Built from `widget-loader/` into `public/widget.js` (`predev` / `prebuild`, not committed; IIFE, ~2.5 KB); served as `/widget.js` with a short `Cache-Control`; injects the iframe for `/embed/[widgetKey]` |
| Avatars | `@dicebear/core` 9 + `@dicebear/glass` 9 | Generated locally, no external requests. Keep core on 9: the style packages are still on 9 and core 10 breaks their peer range |
| Geolocation | `@vercel/functions` `geolocation()` | Returns `country`, `city`, `countryRegion` and more. Its `region` field is Vercel's data center, not the visitor's. No timezone: the widget reports it |
| JWT library | `jose` 6.x | HS256 visitor JWTs and owner room tickets, minted in `apps/web`, verified in `apps/web` (visitor JWTs) and `apps/realtime` (both) |
| User-agent parsing | `ua-parser-js` 1.x, **pinned to major 1** | MIT; 2.x is AGPL-3.0. Server-side only (visitor details: browser and OS); the raw user agent is never stored. No bundled types: a minimal declaration lives in `apps/web/types/ua-parser-js.d.ts` |

## Data

| Concern | Choice | Notes |
| --- | --- | --- |
| Database | Neon Postgres 19 + pgvector | Region `aws-eu-central-1` (Frankfurt), fixed at project creation |
| ORM | Prisma 7, **pinned to 7.10.1** (`prisma`, `@prisma/client`, `@prisma/adapter-neon`) | npm's `latest` for `prisma` points at the 8.0 RC, a different ORM. Prisma 7.10 names its config `prisma7.config.ts`. Lives in `packages/db` |
| Driver | `PrismaNeon` (WebSocket) adapter with the pooled `DATABASE_URL` | Not `PrismaNeonHttp`, which cannot run transactions |
| Migrations | Prisma Migrate over the direct (unpooled) URL | Custom SQL via `prisma migrate dev --create-only` for the `vector` extension and HNSW index |
| Vectors | `Unsupported("vector(1536)")` + TypedSQL (`$queryRawTyped`) | Chunk inserts and similarity search; every TypedSQL query takes the workspace ID |
| Isolation | Workspace-scoped Prisma client (client extension) handed out by oRPC middleware | No RLS, no Neon Data API |
| Database roles | One application role, `app_runtime` (Next.js and Neon Functions); Neon owner role for migrations only | The ingestion function's `DATABASE_URL` is overridden with the pooled `app_runtime` URL; otherwise Neon injects its own default connection string |
| Database driver in the ingestion function | `PrismaNeon` from `packages/db` | Interactive transactions work in Neon Functions (verified 2026-12-06); no `pg` adapter |
| Object Storage SDK | `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` 3.1184.x (`apps/web`) | Neon's documented S3 SDK. Client created lazily in `apps/web/server/storage.ts` with `forcePathStyle: true`, `requestChecksumCalculation`/`responseChecksumValidation: "WHEN_REQUIRED"` (default checksums break presigned PUTs on Neon) and `retryMode: "standard"`, `maxAttempts: 5` (backs off on 503 SlowDown) |

## Neon services

Declared in `neon.ts` and applied with `neon deploy`. Branches: development and production. Neon Auth settings (sign-in methods, plugins, OAuth, trusted domains) are not expressible in `neon.ts`; they are set per branch as listed in [NEON-AUTH.md](NEON-AUTH.md).

| Service | Use |
| --- | --- |
| Neon Auth (Managed Better Auth, `@neon/auth` 0.8.2) | Owner sign-in: email + password, magic link (existing accounts only, 15-minute links), Google. Email verification and password reset by 6-digit code. Shared Neon email sender. Own Google OAuth credentials before deploy. Required settings per branch: [NEON-AUTH.md](NEON-AUTH.md) |
| `@neon/config` 1.14.x (root devDependency, already present) | Types and `defineConfig` for `neon.ts`, which declares `auth: true`, the two storage buckets and the `ingest` function with its trigger; Neon Auth settings live outside it |
| Object Storage | Two buckets. `uploads`: private, knowledge files and text sources (`.txt`), attachments later, served with signed URLs. `user-profile-images`: `public_read`, agent avatars at immutable keys `avatars/<workspaceId>/<uuid>.<ext>`; the database stores the key and the server derives the URL from `AWS_ENDPOINT_URL_S3` (path-style). Both are declared in `neon.ts` |
| Functions | One function, slug `ingest`, in top-level `functions/ingest/`. Details below |
| Function Triggers | `storage_object_created` on bucket `uploads`, prefix `knowledge/`, invoking `ingest`. The auto-close cron is deferred (not in v1) |
| AI Gateway | **Not used** ([ADR 0008](adr/0008-all-model-calls-go-to-openai-directly.md)); `neon.ts` declares no `aiGateway` |
| Data API | **Off** |

### Ingestion function

- Declared in `neon.ts` with its trigger and deployed with `neon deploy`, to the Development branch only for now.
- Env, passed in `neon.ts` as `{ value: process.env.X, required: true }` and resolved at deploy time: `DATABASE_URL` (the pooled `app_runtime` URL, overriding Neon's injected default), `OPENAI_API_KEY`, `REALTIME_PUBLISH_SECRET`, `REALTIME_PUBLISH_URL` (the dev Worker). Storage credentials are injected by Neon.
- Rejects requests without the `X-Neon-Trigger-Invocation-Id` header.
- Workspace comes only from the `KnowledgeSource` row found by object key.
- Delivery is at-least-once and may be out of order:
  - Row missing: answer 503 with `Retry-After` for a while (the row may not be committed yet), then a 2xx no-op.
  - SHA-256 of the object equals the row's content hash and the status is Ready: no-op.
  - Results are applied only if the row still points at this object key (conditional update), in one transaction that deletes the old chunks, inserts the new chunks and vectors, and sets Ready and the hash.
  - After commit, a knowledge source status event is published to the workspace room. A failed publish never fails the work.
- Failures set Failed with a readable reason.
- Known limitation: a row can stay Processing if the trigger gives up retrying after 72 hours.

## AI

All model calls go to OpenAI directly ([ADR 0008](adr/0008-all-model-calls-go-to-openai-directly.md)). No Neon AI Gateway; `@neon/ai-sdk-provider` is removed.

| Concern | Choice | Notes |
| --- | --- | --- |
| SDK | Vercel AI SDK 7 (`ai` 7.x) | v7 renames: `fullStream` → `stream`, `system` → `instructions`, `experimental_output` → `output`, `onFinish` → `onEnd` |
| Provider | `@ai-sdk/openai` 4.x | Responses API for chat models. One `OPENAI_API_KEY` in Next.js and in the ingestion function |
| Classifier model | `gpt-6-luna`, reasoning effort `none` | Strict JSON-schema output. Confirmed by the evaluation in `docs/eval/` (35/35 classes, no wrong Off-topic) |
| Answer model | `gpt-6.1-terra`, reasoning effort `low` | Streaming plus a `handoff` tool (reason + visitor-facing message). Confirmed by the evaluation in `docs/eval/`. `gpt-6.2-sol` at `medium` scored the same with lower p90 latency; switch with `AGENT_ANSWER_MODEL` / `AGENT_ANSWER_EFFORT` |
| Embeddings | `text-embedding-3-small`, 1536 dims, cosine | `EMBEDDING_MODEL` and `EMBEDDING_DIMENSIONS` in `packages/shared`, used by both the ingestion function and Next.js |
| Config | `apps/web/server/agent/config.ts` | Defaults above; env overrides `AGENT_CLASSIFIER_MODEL`, `AGENT_CLASSIFIER_EFFORT`, `AGENT_ANSWER_MODEL`, `AGENT_ANSWER_EFFORT`, `AGENT_SIMILARITY_THRESHOLD` |
| Similarity threshold | `0.2` (set by the evaluation; `AGENT_SIMILARITY_THRESHOLD`) | Minimum cosine similarity for a retrieved chunk; top 5 chunks above it |
| Evaluation | `docs/eval/` cases + `apps/web/evals/agent.eval.ts` | Run manually with real OpenAI calls; not in CI |
| PDF parsing | `unpdf` (ingestion function) | No OCR; a PDF with no text layer fails with "no readable text found". Markdown and TXT are read as text |
| Chunking | At most 1,200 characters, up to 200 characters of overlap at a word boundary | Embeddings via `embedMany` (provider batch size, `maxParallelCalls: 2`) |

- Always set reasoning effort explicitly: GPT-6 models default to `medium`, which costs seconds. `gpt-6.2-sol` and `gpt-6.2-astra` reject `none`.
- Never use `gpt-5-nano` or `gpt-5-mini` (shut down 2026-12-11).
- Put fixed instructions first in every request so prompt caching applies.
- Models are text-only in v1: no image input.

## Realtime

| Concern | Choice | Notes |
| --- | --- | --- |
| Server | `partyserver` on Cloudflare Workers + Durable Objects | Deployed with `wrangler`; config in `apps/realtime/wrangler.jsonc` (`nodejs_compat`, Durable Object bindings and migrations written by hand). Free plan: SQLite-backed Durable Objects (`new_sqlite_classes`) |
| Dev Worker | `marshalldesk-realtime-dev` at `https://marshalldesk-realtime-dev.marshal-desk-realtime.workers.dev` | `wrangler deploy --env dev`. Used by the Development branch's ingestion function and by local end-to-end checks; the production Worker is deployed at launch. See [apps/realtime/README.md](../apps/realtime/README.md) |
| Client | `partysocket` 1.3.x (`usePartySocket` in `apps/web/lib/realtime/use-room.ts`) | The `query` function fetches a fresh room ticket or visitor JWT on every (re)connect and must reject with a real `Error` (issue #434) |
| Docs | https://github.com/cloudflare/partykit | docs.partykit.io covers the shut-down hosted platform; its `partykit/server` API no longer applies |

## Hosting

| Concern | Choice | Notes |
| --- | --- | --- |
| Web app | Vercel, functions pinned to `fra1` | API route `maxDuration` 60 s; the agent pipeline runs in Next.js `after()`, which shares that limit |
| Realtime | Cloudflare (own account), free plan | |
| Data, auth, storage, functions | Neon, `aws-eu-central-1` | |
| Observability | Platform logs only | No Sentry or analytics |

## Secrets

Kept in each platform's environment settings, never in the repo:

- Neon database URLs (pooled for runtime, direct for migrations)
- Neon Auth configuration and Google OAuth credentials
- OpenAI API key (Next.js and the ingestion function)
- Visitor JWT signing secret (shared by Next.js and the realtime Worker)
- Room ticket secret (shared by Next.js and the realtime Worker; owner room tickets, [ADR 0007](adr/0007-realtime-rooms-and-owner-room-tickets.md))
- Realtime publish secret (shared by Next.js, the ingestion function and the realtime Worker)
- The realtime Worker's allowed app origins (`APP_ORIGIN`)
- Object storage credentials (Next.js; Neon injects them into functions)

## Not yet decided

- CI (whether type checks, lint and tests run automatically).
- Production domain names for the dashboard, API and `widget.js`.
