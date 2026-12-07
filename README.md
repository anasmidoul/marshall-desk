# Milo

Open-source customer support chat. A business embeds one script tag on its website. An AI agent answers visitors only from that business's own knowledge (PDF, Markdown, TXT and text sources), declines everything else, and the owner can take over any conversation live from the dashboard.

- **Grounded answers.** Retrieval over the workspace's own knowledge base (pgvector). Off-topic questions are declined instead of answered.
- **Human takeover.** Conversations move between Agent, Waiting, Human and Closed. The owner picks one up and the visitor keeps chatting in the same thread.
- **Realtime.** Messages, typing and inbox updates stream over WebSockets to both the widget and the dashboard.
- **Workspace isolation.** Every query is scoped to the workspace on the server, and tests cover each procedure group.

Product behaviour and scope: [PRD.md](PRD.md). Vocabulary: [GLOSSARY.md](GLOSSARY.md).

<img width="1440" height="680" alt="Captura de pantalla 2026-12-07 a las 13 34 56" src="https://github.com/user-attachments/assets/d61e7ef7-89e6-4d15-bc57-cfdb279619e1" />

## Embedding the widget

After signing up, each workspace gets a widget key. Paste the snippet from **Widget settings → Install** into your site:

```html
<script src="https://<your-milo-host>/widget.js" data-widget="<widget-key>" async></script>
```

The widget only loads on the domains listed in the workspace's allowed domains.

## Architecture

| Path | Holds |
| --- | --- |
| `apps/web` | Next.js app on Vercel: dashboard, widget iframe, oRPC API, agent pipeline |
| `apps/realtime` | `partyserver` Worker on Cloudflare: realtime rooms for workspaces and conversations |
| `packages/db` | Prisma schema, migrations, TypedSQL, workspace-scoped client |
| `packages/contract` | oRPC contract: Zod schemas and routes |
| `packages/shared` | Conversation state machine, realtime event types |
| `functions/ingest` | Neon Function that parses, chunks and embeds uploaded knowledge sources |

It runs on Neon (Postgres + pgvector, Auth, Object Storage, Functions), Vercel, Cloudflare Workers with Durable Objects, and OpenAI. The diagram is in [PRD.md](PRD.md#system). Versions are pinned in [docs/TECH-STACK.md](docs/TECH-STACK.md), and the reasoning behind the main choices is in [docs/adr/](docs/adr/).

## Running it yourself

Milo needs accounts on Neon, Cloudflare, Vercel and OpenAI. The free plans of Neon, Cloudflare and Vercel are enough; only OpenAI usage costs money. [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md) walks through setting up each service, local development and the production deploy.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security issue, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
