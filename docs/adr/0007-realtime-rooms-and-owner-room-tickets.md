---
status: accepted
---

# Realtime rooms carry the workspace, and owners join with room tickets

The realtime Worker (`apps/realtime`, partyserver) has two Durable Object classes: **`Workspace`** (one room per workspace: the inbox and owner notifications) and **`Conversation`** (one room per conversation: the widget and the open dashboard view). Room names carry the workspace, `<wid>` and `<wid>.<cid>`, so the Worker authorizes a connection from the token and the room name alone, without a database. Owners connect with a **room ticket**: a short-lived HS256 token (`aud: marshaldesk-realtime`, `sub`, `wid`, `role: owner`, `exp` about 60 seconds to connect, `sexp` ending the socket session after 5 minutes) that Next.js mints in a `dashboard.*` procedure after the membership check. A ticket without `cid` opens only the workspace room; a conversation room needs a ticket carrying that room's `cid`, minted after checking the conversation belongs to the workspace. Visitors connect with their visitor JWT, which only a `Conversation` room with a matching `wid` and `cid` accepts. Only the server publishes, by HTTP POST with a separate publish secret, after the database commit: Next.js, and the knowledge ingestion function (`functions/ingest`, `knowledge.source` events to the workspace room). This refines [ADR 0001](0001-partykit-on-cloudflare-for-realtime.md), which planned to verify the owner's Neon Auth JWT in the Worker.

## Considered options

- **Verify the owner's Neon Auth JWT against Neon's JWKS in the Worker.** It proves who the owner is, not which workspace they belong to; membership lives in Postgres, and Managed Auth can't add a workspace claim.
- **Have the Worker call back to Next.js on every connect.** Adds latency to every (re)connect, and realtime goes down whenever Next.js does.
- **Neon Auth organization plugin claims.** Would make the auth service a second source of truth for membership.
- **One Durable Object class with prefixed room names.** Works, but mixes two kinds of room with different audiences and authorization rules in one class.
- **A single workspace room for everything.** Visitors would receive other visitors' messages.

## Consequences

- Three secrets: the visitor JWT secret (Next.js and the Worker), the room ticket secret (Next.js and the Worker), and the publish secret (Next.js, the ingestion function and the Worker). Each one leaks only its own capability.
- Clients fetch a fresh token on every (re)connect; sockets close with code 4401 when their session ends and reconnect with a new one. The short owner session bounds how long a socket outlives a revoked membership.
- The Worker accepts the app's origin (`APP_ORIGIN`, a comma-separated allow-list set as a Worker secret so it survives deploys) caps typing relays per connection, strips inbound `x-md-*` and `x-partykit-*` headers, and assigns its own connection IDs. Every room open, the first included, resyncs the client from Postgres.
- Durable Objects store nothing. A publish failure never fails a mutation; clients resync from Postgres when they reconnect.
- Browsers send only typing events, authorized by the connection's verified role. The `Conversation` room relays visitor typing to its `Workspace` room by Durable Object RPC, so the inbox list can show "visitor is typing…".
