---
status: accepted
---

# Contract-first oRPC with TanStack Query instead of Server Actions

Every read and write in MarshallDesk is an oRPC procedure. Contracts (Zod input/output schemas plus OpenAPI routes) live in `packages/contract` and are implemented in `apps/web`. The same router is served twice: by `RPCHandler` at `/api/rpc` for the app, and by `OpenAPIHandler` at `/api/v1` with the spec at `/api/v1/openapi.json`. TanStack Query sits on top. Server Components prefetch through oRPC's server-side client and hydrate with `HydrationBoundary`; client components use `useQuery` and `useMutation`; PartyKit events update the query cache. Server Actions are not used. We use oRPC v2, pinned to its beta tag.

## Why

- One explicit API surface serves the dashboard and the widget alike, each with its own middleware (owner session, or visitor JWT) that also hands out the workspace-scoped Prisma client.
- Contract-first keeps input validation, types and the OpenAPI description in one place.
- TanStack Query gives caching, optimistic updates and a single place for realtime events to land.
- Preference: the team prefers explicit procedures over Server Actions.

## Considered options

- **Server Actions** for mutations, with Server Components for reads. Less code, but no explicit API surface, no OpenAPI, harder to share with the widget, and TanStack Query advises against Server Actions as query functions.
- **Hand-written Route Handlers.** No contract, so types and validation would be duplicated.
- **oRPC v1 (stable, 1.16.x).** Safer, but v2 is described by its maintainers as close to stable, and orpc.dev now documents v2.

## Consequences

- A pre-release dependency: oRPC is pinned to `2.0.0-beta.x`, and the implementing agent must use the v2 docs (orpc.dev), not v1.orpc.dev. The v1 and v2 docs disagree on server-client setup (`server-only`).
- The widget iframe is same-origin with the API, so widget calls need no CORS.
- The OpenAPI surface exists but has no API keys or external consumers in v1; it uses the same session and visitor-JWT auth.
- `widget.sendMessage` returns immediately and runs the agent pipeline in Next.js `after()`, within the route's 60-second `maxDuration`.
