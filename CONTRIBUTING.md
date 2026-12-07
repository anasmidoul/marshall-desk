# Contributing to Milo

Thanks for helping. This file covers how to get a change merged. The project's working rules live in [AGENTS.md](AGENTS.md); they apply to human and AI contributors alike, so read it first.

## Setup

Follow [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md) through "Local development". You need your own Neon development branch, because the TypedSQL types and the workspace-isolation tests run against a real database.

## Before you open a pull request

From the repo root, all of these must pass:

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm build                              # when apps/web changed
pnpm --filter @milo/web test            # workspace-isolation tests
pnpm --filter @milo/realtime test       # when apps/realtime changed
```

## Ground rules

- **Scope.** [PRD.md](PRD.md) is the source of truth for behaviour. Its Non-goals section lists what v1 leaves out on purpose. Open an issue before building something outside it.
- **Dependencies.** Pinned in [docs/TECH-STACK.md](docs/TECH-STACK.md). A new dependency needs a row there, with a reason, in the same pull request.
- **Names.** Use the terms in [GLOSSARY.md](GLOSSARY.md), including in UI copy.
- **Workspace isolation.** A workspace ID comes only from a verified source: the owner's membership, the visitor JWT, or the knowledge source row. Never from request input. Every new procedure group gets an isolation test. Details are in [AGENTS.md](AGENTS.md#workspace-isolation).
- **Architecture changes.** Changes to realtime, data access, the API layer or embeddings start with an ADR in [docs/adr/](docs/adr/).
- **UI.** Follow [docs/DESIGN.md](docs/DESIGN.md).

## Pull requests

Keep each pull request to one change. Say what changed and why, and how you checked it. Link the issue if there is one.
