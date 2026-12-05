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
| Tests | Vitest | Only the conversation state machine and workspace isolation |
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
| Database roles | One application role (Next.js and Neon Functions); Neon owner role for migrations only | |
| Object Storage SDK | `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` 3.1184.x (`apps/web`) | Neon's documented S3 SDK. Client created lazily in `apps/web/server/storage.ts` with `forcePathStyle: true`, `requestChecksumCalculation`/`responseChecksumValidation: "WHEN_REQUIRED"` (default checksums break presigned PUTs on Neon) and `retryMode: "standard"`, `maxAttempts: 5` (backs off on 503 SlowDown) |

## Neon services

Declared in `neon.ts` and applied with `neon deploy`. Branches: development and production. Neon Auth settings (sign-in methods, plugins, OAuth, trusted domains) are not expressible in `neon.ts`; they are set per branch as listed in [NEON-AUTH.md](NEON-AUTH.md).

| Service | Use |
| --- | --- |
| Neon Auth (Managed Better Auth, `@neon/auth` 0.8.2) | Owner sign-in: email + password, magic link (existing accounts only, 15-minute links), Google. Email verification and password reset by 6-digit code. Shared Neon email sender. Own Google OAuth credentials before deploy. Required settings per branch: [NEON-AUTH.md](NEON-AUTH.md) |
| `@neon/config` 1.14.x (root devDependency) | Types and `defineConfig` for `neon.ts`, which declares `auth: true` and the two storage buckets; Neon Auth settings live outside it |
| Object Storage | Two buckets. `uploads`: private, knowledge files and text sources (`.txt`), attachments later, served with signed URLs. `user-profile-images`: `public_read`, agent avatars at immutable keys `avatars/<workspaceId>/<uuid>.<ext>`; the database stores the key and the server derives the URL from `AWS_ENDPOINT_URL_S3` (path-style). Both are declared in `neon.ts` |
| Functions | Ingestion on `storage_object_created` (idempotent: deliveries can repeat); hourly cron for auto-close |
| AI Gateway | Classifier and answer models |
| Data API | **Off** |

## AI

| Concern | Choice | Notes |
| --- | --- | --- |
| SDK | Vercel AI SDK 7 (`ai` 7.x) | v7 renames: `fullStream` → `stream`, `system` → `instructions`, `experimental_output` → `output`, `onFinish` → `onEnd` |
| Chat provider | `@neon/ai-sdk-provider` 1.6.x | Claims AI SDK v7 support but depends on v6-era provider packages; verify first in milestone 4. Fallback: `@ai-sdk/openai-compatible` pointed at the gateway's OpenAI-compatible endpoint |
| Models | Classifier and answer models chosen during implementation | Both must accept images |
| Embeddings | OpenAI `text-embedding-3-small` (1536 dims) via `@ai-sdk/openai` | Called directly, not through the gateway ([ADR 0004](adr/0004-openai-embeddings-outside-the-ai-gateway.md)). Ingestion and the agent pipeline must use the same model |
| PDF parsing | `unpdf` | No OCR |

## Realtime

| Concern | Choice | Notes |
| --- | --- | --- |
| Server | `partyserver` on Cloudflare Workers + Durable Objects | Deployed with `wrangler`; config in `apps/realtime/wrangler.jsonc` (`nodejs_compat`, Durable Object bindings and migrations written by hand) |
| Client | `partysocket` 1.3.x (`usePartySocket` in `apps/web/lib/realtime/use-room.ts`) | The `query` function fetches a fresh room ticket or visitor JWT on every (re)connect and must reject with a real `Error` (issue #434) |
| Docs | https://github.com/cloudflare/partykit | docs.partykit.io covers the shut-down hosted platform; its `partykit/server` API no longer applies |

## Hosting

| Concern | Choice | Notes |
| --- | --- | --- |
| Web app | Vercel, functions pinned to `fra1` | API route `maxDuration` 60 s; the agent pipeline runs in Next.js `after()`, which shares that limit |
| Realtime | Cloudflare (own account) | |
| Data, auth, storage, functions, AI gateway | Neon, `aws-eu-central-1` | |
| Observability | Platform logs only | No Sentry or analytics |

## Secrets

Kept in each platform's environment settings, never in the repo:

- Neon database URLs (pooled for runtime, direct for migrations)
- Neon Auth configuration and Google OAuth credentials
- Neon AI Gateway token and base URL
- OpenAI API key
- Visitor JWT signing secret (shared by Next.js and PartyKit)
- Room ticket secret (shared by Next.js and PartyKit; owner room tickets, [ADR 0007](adr/0007-realtime-rooms-and-owner-room-tickets.md))
- PartyKit publish secret (shared by Next.js, Neon Functions and PartyKit)
- Object storage credentials

## Not yet decided

- Classifier and answer models.
- DOCX support.
- Chunk size and overlap; the similarity threshold value.
- CI (whether type checks, lint and tests run automatically).
- Production domain names for the dashboard, API and `widget.js`.
