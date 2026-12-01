---
status: superseded by ADR-0005
---

# Data API for owners, direct SQL for visitors and server jobs

> Superseded by [ADR 0005](0005-prisma-with-server-side-workspace-isolation.md): all data access now goes through Prisma on the server, and the Data API is turned off. Kept for the reasoning below, which still explains why the Data API could not serve visitors.

We use no ORM. The dashboard reads data and changes settings through the Neon Data API with the owner's Neon Auth JWT, so RLS enforces workspace access. Everything else (the widget API, the agent pipeline, dashboard actions with side effects, and Neon Functions) uses a direct Postgres connection (`@neondatabase/serverless`) with plain SQL, where the server derives `workspace_id` from a verified source and filters every query by it.

## Why the split

- The Data API trusts exactly one JWT issuer at a time. Owners use Neon Auth, so anonymous visitor JWTs we mint cannot also be accepted.
- The Data API has no service or bypass role, so server jobs (ingestion, auto-close, the agent pipeline) cannot use it with system privileges.
- Actions with side effects (sending a message, Takeover, Hand back, Close) must also publish realtime events and run agent logic, which belongs on the server.

## Considered options

- **Data API for everything, with visitor JWTs from our own JWKS.** Would require dropping Neon Auth as the Data API's issuer.
- **Direct SQL for everything, no Data API.** Simpler, but loses RLS as the enforced boundary for the dashboard.
- **An ORM.** Rejected by preference at the time.

## Consequences

- Two data paths with different enforcement: RLS on the Data API path, server-side scoping on the direct path.
- RLS goes through a `workspace_members` table even though v1 has one member per workspace, which makes v2 teams an additive change.
