---
status: accepted
---

# PartyKit on our own Cloudflare account for realtime

MarshallDesk needs live delivery of messages, streamed agent replies, typing indicators and state changes to the widget and the dashboard. We use PartyKit's `partyserver` deployed to our own Cloudflare account (Workers + Durable Objects), with `partysocket` in the browser. Postgres stays the only source of truth: only Next.js and Neon Functions publish events to rooms, and rooms store nothing.

## Considered options

- **Neon Realtime.** Would keep everything on Neon, but it is in beta and offers live SQL queries rather than broadcast or presence.
- **WebSockets on Vercel or Neon Functions.** Possible, but we would build rooms, fan-out and reconnection ourselves.
- **PartyKit's hosted platform.** Shut down in October 2026; no longer an option.

## Consequences

- A third platform (Cloudflare) with its own account, deploy (`wrangler`) and config (`apps/realtime/wrangler.jsonc`). Durable Object bindings and migrations are written by hand.
- The docs to follow are github.com/cloudflare/partykit, not docs.partykit.io; old `partykit/server` examples do not apply.
- PartyKit must verify two token types: owner room tickets and visitor JWTs, both HS256 with their own secrets. (This originally said owner JWTs against Neon Auth's JWKS; [ADR 0007](0007-realtime-rooms-and-owner-room-tickets.md) replaced that with room tickets minted by Next.js.)
- Agent replies stream through PartyKit too: Next.js publishes the reply text to the conversation room in batches of about 100 ms. One delivery channel serves the widget and the dashboard, the owner watches answers form live, and a widget that reconnects mid-answer still receives it. The cost is many publishes per answer, kept down by batching.
