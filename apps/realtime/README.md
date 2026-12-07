# @marshal-desk/realtime

The realtime Worker: `partyserver` rooms on Cloudflare Workers and Durable Objects ([ADR 0001](../../docs/adr/0001-partykit-on-cloudflare-for-realtime.md), [ADR 0007](../../docs/adr/0007-realtime-rooms-and-owner-room-tickets.md)).

- **Rooms.** `Workspace` at `/parties/workspace/<wid>` (the owner's inbox) and `Conversation` at `/parties/conversation/<wid>.<cid>` (the widget and the owner's open conversation view).
- **Connecting.** Every WebSocket upgrade is checked before it reaches a room (`src/authorize.ts`): room-name shape, `Origin` in `APP_ORIGIN`, and a `token` query parameter holding an owner room ticket or a visitor JWT that matches the room.
- **Publishing.** Next.js and the ingestion function publish with `POST /parties/<ns>/<room>` and `Authorization: Bearer <REALTIME_PUBLISH_SECRET>`. The room validates the event against its schema in `packages/shared` and broadcasts it.
- **Browsers** send only typing events in conversation rooms.
- **Storage.** Rooms store nothing but the alarm that closes expired sockets. Postgres is the only source of truth.

Use the docs at https://github.com/cloudflare/partykit, not docs.partykit.io (the shut-down hosted platform).

## Configuration

`wrangler.jsonc` holds the bindings, the Durable Object migration and the `dev` environment. Everything that differs per environment is a Worker secret (secrets survive deploys; dashboard variables don't):

| Name | Value |
| --- | --- |
| `APP_ORIGIN` | Origin(s) allowed to open sockets: one origin or a comma-separated list without spaces or paths, e.g. `http://localhost:3000` for dev |
| `VISITOR_JWT_SECRET` | Verifies visitor JWTs. Same value as the web app's |
| `REALTIME_TICKET_SECRET` | Verifies owner room tickets. Same value as the web app's |
| `REALTIME_PUBLISH_SECRET` | Bearer token for publishes. Same value as the web app's and the ingestion function's |

The free Cloudflare plan is enough: the Durable Objects are SQLite-backed (`new_sqlite_classes` migration) and no paid features are used.

## Local development

1. Copy `.dev.vars.example` to `.dev.vars` (gitignored) and fill in the values, matching `apps/web/.env.local`.
2. From the repo root: `pnpm --filter @marshal-desk/realtime dev` (Wrangler on port 8787).
3. In `apps/web/.env.local`: `NEXT_PUBLIC_REALTIME_HOST=localhost:8787` and `REALTIME_PUBLISH_URL=http://localhost:8787`.

Tests: `pnpm --filter @marshal-desk/realtime test`.

A Neon Function can't reach localhost, so the ingestion function on the Development branch publishes to the dev Worker. To check ingestion end to end, point the local web app at the dev Worker too:

```
NEXT_PUBLIC_REALTIME_HOST=marshalldesk-realtime-dev.marshal-desk-realtime.workers.dev
REALTIME_PUBLISH_URL=https://marshalldesk-realtime-dev.marshal-desk-realtime.workers.dev
```

## Deployment

| | Dev | Production |
| --- | --- | --- |
| Worker | `marshalldesk-realtime-dev` ("MarshallDesk Realtime Dev") | The top-level config (`marshal-desk-realtime`) |
| URL | `https://marshalldesk-realtime-dev.marshal-desk-realtime.workers.dev` | Not deployed yet, deliberately: it is deployed at launch |
| Deploy | `wrangler deploy --env dev` from `apps/realtime` | `wrangler deploy` from `apps/realtime` |
| Secrets | `wrangler secret put <NAME> --env dev` | `wrangler secret put <NAME>` |

- Secrets are per Worker. `wrangler secret put` reads the value from stdin; never pass it as an argument, where it would land in shell history.
- Each Worker's secrets must match the environment it serves: the dev Worker's match the local web app and the Development branch's ingestion function, and its `APP_ORIGIN` includes `http://localhost:3000`.
- When event schemas in `packages/shared` change, redeploy the dev Worker; it rejects events it doesn't know.
