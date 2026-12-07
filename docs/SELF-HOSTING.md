# Self-hosting Milo

How to run your own Milo: a development setup on your machine, then a production deploy. Versions are pinned in [TECH-STACK.md](TECH-STACK.md).

## What you need

- **Node.js 24** and **pnpm 12** (the version in `package.json` → `packageManager`)
- **Neon** account: Postgres with pgvector, Neon Auth, Object Storage, Functions. The free plan is enough.
- **Cloudflare** account: one Worker with SQLite-backed Durable Objects. The free plan is enough.
- **Vercel** account for the web app. The Hobby plan is for non-commercial use only.
- **OpenAI** API key, for every model call (classifier, answers, embeddings). This is the only cost.
- CLIs: `neon` (`npx neon@9`), `wrangler` (installed with `apps/realtime`), `psql`, and optionally `vercel`.

## How it fits together

| Environment | Neon branch | Realtime Worker | Web app |
| --- | --- | --- | --- |
| Development | `development` | `milo-realtime-dev` (`wrangler deploy --env dev`) | `pnpm dev` on `localhost:3000` |
| Production | `production` (the project's default branch) | `milo-realtime` (`wrangler deploy`) | Vercel |

Development has a deployed Worker too because the ingestion function runs on Neon and can't reach `localhost`.

Four shared secrets tie the pieces together. Generate a separate set for each environment, at least 32 characters each, with `openssl rand -hex 32`:

| Secret | Used by |
| --- | --- |
| `NEON_AUTH_COOKIE_SECRET` | web app |
| `VISITOR_JWT_SECRET` | web app, Worker |
| `REALTIME_TICKET_SECRET` | web app, Worker |
| `REALTIME_PUBLISH_SECRET` | web app, Worker, ingestion function |

## 1. Neon project

1. Create a Neon project. The default branch is your production branch. Create a `development` branch from it.
2. Log the CLI in with `npx neon@9 login`.
3. Apply `neon.ts` to the development branch. It turns on Neon Auth, creates the `uploads` and `user-profile-images` buckets, and deploys the ingestion function with its upload trigger. The function reads its environment from a file:

   ```sh
   # dev-ingest.env (keep it out of git)
   DATABASE_URL=        # pooled app_runtime URL, see step 2
   OPENAI_API_KEY=
   REALTIME_PUBLISH_URL=https://milo-realtime-dev.<your-subdomain>.workers.dev
   REALTIME_PUBLISH_SECRET=
   ```

   ```sh
   npx neon@9 deploy --project-id <project-id> --branch development --env dev-ingest.env --no-env-pull
   ```

   Always pass `--branch`. Without it, the deploy goes to the default branch, which is production. If the database and Worker aren't set up yet, finish steps 2 and 4 first and run this deploy last.

4. Configure Neon Auth on the branch to match the table in [NEON-AUTH.md](NEON-AUTH.md). `neon.ts` can't hold those settings.
5. Create an Object Storage credential for the branch with `storage:read` and `storage:write` (Console → Storage). The web app uses it to upload agent avatars.

## 2. Database

Follow [packages/db/README.md](../packages/db/README.md) "Production database setup" on each branch, development first:

1. Run migrations with `DIRECT_URL` set to the branch's **direct** owner URL (`neondb_owner`, host without `-pooler`): `pnpm --filter @milo/db migrate:deploy`. During development, `migrate:dev` does this.
2. Create the least-privilege `app_runtime` role with [`packages/db/sql/app-role.sql`](../packages/db/sql/app-role.sql) over the same direct URL. Don't create it in the Console: roles made there belong to `neon_superuser`.
3. The app connects as `app_runtime` on the **pooled** host (`-pooler`). That is `DATABASE_URL` everywhere.

## 3. Local development

1. `pnpm install`
2. Copy `packages/db/.env.example` to `packages/db/.env`. Set `DIRECT_URL` (owner, direct) and `DATABASE_URL` (app role, pooled) for the development branch. Then run `pnpm --filter @milo/db generate`, which needs a database to type the TypedSQL queries.
3. Copy `apps/web/.env.example` to `apps/web/.env.local` and fill it in from the development branch. Each variable is described in that file.
4. Realtime: copy `apps/realtime/.dev.vars.example` to `.dev.vars`, with the same three shared secrets and `APP_ORIGIN=http://localhost:3000`. Then either:
   - run it locally with `pnpm --filter @milo/realtime dev` and set `NEXT_PUBLIC_REALTIME_HOST=localhost:8787`, `REALTIME_PUBLISH_URL=http://localhost:8787`, or
   - use the dev Worker (step 4), which you need anyway for ingestion events to reach the dashboard.
5. `pnpm dev`, then open `http://localhost:3000`.

## 4. Realtime Worker

From `apps/realtime`:

```sh
pnpm exec wrangler deploy --env dev      # development Worker
pnpm exec wrangler deploy --env=""       # production Worker
```

Then set four secrets on each Worker. Add `--env dev` for the development one. `wrangler secret put` reads the value from stdin, so it stays out of your shell history:

```sh
pnpm exec wrangler secret put APP_ORIGIN               # e.g. https://<your-milo-host>
pnpm exec wrangler secret put VISITOR_JWT_SECRET
pnpm exec wrangler secret put REALTIME_TICKET_SECRET
pnpm exec wrangler secret put REALTIME_PUBLISH_SECRET
```

`APP_ORIGIN` lists the origins allowed to open sockets: one origin or a comma-separated list without spaces. More in [apps/realtime/README.md](../apps/realtime/README.md).

## 5. Production

1. **Database:** step 2 on the production branch.
2. **Neon Auth:** apply the production column of [NEON-AUTH.md](NEON-AUTH.md). Add your app's origin as a trusted domain and turn `allow_localhost` off.
3. **Worker:** deploy the production Worker (step 4), with `APP_ORIGIN` set to your app's origin.
4. **Ingestion function:** `npx neon@9 deploy --project-id <project-id> --branch production --env prod-ingest.env --no-env-pull`. Use production values in that file, pointing at the production Worker.
5. **Vercel:** import the repository with these settings:
   - Root directory `apps/web`, framework Next.js, Node.js 24. Functions run in `fra1` by default in this repo; pick a region near your Neon database.
   - **Turn off Vercel Authentication** (Settings → Deployment Protection) for production. Otherwise the widget and the public pages sit behind a Vercel login.
   - Preview deployments need their own environment, so turn them off unless you set one up.
   - Production environment variables: everything in `apps/web/.env.example`, filled in for production, plus `DIRECT_URL`. Set `DIRECT_URL` to the same `app_runtime` user on the **direct** host. The build's `prisma generate --sql` needs it because the pooler drops prepared statements. Never put the owner URL in Vercel.
6. **Smoke test:** sign up with the email code, then try a password reset, a magic link and Google sign-in. Install the widget on a test page from an allowed domain, upload a knowledge file and wait for it to show Ready, then ask a question and take over the conversation from the inbox.

## Changing the agent

Models, reasoning effort and the retrieval threshold have defaults in `apps/web/server/agent/config.ts`. You can override them with the `AGENT_*` variables in `apps/web/.env.example`. Check changes with the evaluation: `pnpm --filter @milo/web eval:agent` runs `docs/eval/` against real OpenAI calls.
