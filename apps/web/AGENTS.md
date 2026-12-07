<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# apps/web

Project-wide rules are in the root [AGENTS.md](../../AGENTS.md). This file covers the Next.js app.

## Routes

- App Router under `app/`, no `src/`.
- `app/(auth)/`: the `/auth/*` pages (sign-up, sign-in, verification, reset) and `/onboarding`.
- Dashboard under `app/dashboard/`; widget iframe under `app/embed/[widgetKey]/`.
- `app/api/auth/[...path]/route.ts` is the Neon Auth handler.
- oRPC handlers: `RPCHandler` in `app/api/rpc/[[...rest]]/route.ts`, `OpenAPIHandler` in `app/api/v1/[[...rest]]/route.ts`. Both delegate to `server/handlers.ts`.
- `server/` holds the oRPC router, middleware and handlers.
- `proxy.ts` (Next.js 16's `middleware.ts`) runs the Neon Auth middleware for `/dashboard` and `/onboarding` (it only redirects; pages and procedures check the session themselves) and sets the embed page's `Content-Security-Policy: frame-ancestors` from the workspace's allowed domains (`server/embed-policy.ts`).
- `/widget.js` is the loader, built from `widget-loader/` by esbuild into `public/widget.js` (`predev` / `prebuild`; not committed).

## Data flow

- Prisma is touched only inside oRPC procedures, through the workspace-scoped client the middleware provides. Pages and components reach data through procedures.
- Before a workspace is known, `server/` uses the pre-workspace helpers of `@marshal-desk/db`: `findMembershipByUserId` (dashboard middleware), `createWorkspaceForOwner` (onboarding) and `findPublicWidgetByKey` (the public widget config, the visitor-session exchange and the embed's CSP). ESLint keeps them and `createWorkspaceDb` inside `server/` and `tests/`. `findKnowledgeSourceByObjectKey` belongs to the ingestion function (`functions/ingest`) and is forbidden everywhere in `apps/web`.
- `widget.*` procedures take the workspace and conversation only from the verified visitor JWT (`Authorization: Bearer`), never from input; the owner's session cookie is ignored there.
- Server Components prefetch through oRPC's server-side client and pass data down with TanStack Query's `HydrationBoundary`.
- Client components read with `useQuery` / `useSuspenseQuery` and write with `useMutation`, using `@orpc/tanstack-query` utilities.
- PartyKit events update the TanStack Query cache directly.
- The agent pipeline (`server/agent/`) runs in `after()` within the API route's `maxDuration` (60 s), started from `widget.sendMessage` through `context.defer`. Model IDs, reasoning efforts and the similarity threshold live in `server/agent/config.ts`.

## UI

The design system (tokens, type, motion, component variants) is in [docs/DESIGN.md](../../docs/DESIGN.md).

- shadcn/ui on Base UI (style `base-nova`). Add components with `pnpm dlx shadcn@latest add <name>` from `apps/web`, and check `components/ui/` before adding. Decline overwriting existing files: they carry project variants.
- A new look for a component is a new `cva` variant in `components/ui/`; page code uses `className` for layout only.
- Base UI composes with the `render` prop (not Radix's `asChild`); a link styled as a button uses `buttonVariants()` on `<Link>`.
- Style with semantic tokens (`bg-background`, `text-muted-foreground`), `gap-*` for spacing, and `cn` from `@/lib/utils`. Icons come from `lucide-react`.
- Agent and owner messages render through Streamdown.
- UI copy names the agent by its configured name and avatar; the label "AI" never appears.

## Checks

- `pnpm typecheck` here runs `next typegen` before `tsc`, so route types such as `LayoutProps` exist.
- `pnpm --filter @marshal-desk/web test` runs the isolation tests against the Development database: it needs `DATABASE_URL` in `.env.local`.
- `next build` needs the `NEON_AUTH_*` variables set.
