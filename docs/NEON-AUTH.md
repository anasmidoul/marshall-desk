# Neon Auth settings

The Neon Auth settings Milo needs on each branch. `neon.ts` can only declare `auth: true`; every setting below lives in Neon itself, so a `neon deploy` neither applies nor checks them. Verify them against this file whenever auth behaves unexpectedly, before a deploy, and after any change in the Console.

Product behaviour these settings implement: [PRD.md](../PRD.md) "Sign-up and account". Package versions: [TECH-STACK.md](TECH-STACK.md).

Project: **Milo**, id `square-firefly-79169780`.

## Required settings

| Setting | Development `br-purple-sea-bg4ld27h` (applied, verified 2026-12-01) | Production `br-super-tooth-bg5sto1n` (applied, verified 2026-12-07) |
| --- | --- | --- |
| Email + password: `enabled` | `true` | `true` |
| `allow_sign_up` | `true` | `true` |
| Verify email on sign-up: `verify_email_on_sign_up` as `get_neon_auth_config` reports it, `send_verification_email_on_sign_up` as the update parameter | `true` | `true` |
| `email_verification_method` | `otp` (6-digit code) | `otp` |
| `require_email_verification` | `true` | `true` |
| `verify_email_on_sign_in` | `false` | `false` |
| `auto_sign_in_after_verification` | `true` (Neon default; open item) | default (open item) |
| `revoke_sessions_on_password_reset` | `false` (Neon default; open item) | default (open item) |
| Magic link plugin | enabled, `expires_in` 15 min, `disable_sign_up` `true` | same |
| Organization plugin | disabled | disabled |
| Phone number plugin | disabled | disabled |
| OAuth: Google | shared Neon dev credentials | shared Neon credentials for now (decided 2026-12-07); own Google OAuth client when the custom domain arrives, redirect URI `{NEON_AUTH_BASE_URL}/callback/google` |
| Email provider | shared (`auth@mail.myneon.app`, sender name "Neon Auth") | shared |
| Application name | `Milo` | `Milo` |
| Trusted domains (`trusted_origins`) | `[]` | `https://milo-support.vercel.app` |
| `allow_localhost` | `true` | `false` |
| Webhook | off | off |
| `logs_export` | enabled | enabled |

**Open items.** `auto_sign_in_after_verification` (currently `true`) and `revoke_sessions_on_password_reset` (currently `false`) are undecided and left at Neon's defaults. Record the decision here when one is made.

Verification and reset codes expire after 5 minutes and stop working after 3 wrong attempts (Better Auth defaults; not configurable here).

`disable_sign_up` on the magic link plugin is what keeps magic links to existing accounts; the app shows the same generic confirmation whether or not the email has an account.

## Known limits

- **Account existence on code entry.** The steps that request a code or a magic link answer the same whether or not the email has an account. The steps that check a code do not: a wrong code for an unknown email can answer `INVALID_OTP` where a real account's code answers `TOO_MANY_ATTEMPTS` or `OTP_EXPIRED`. This is Better Auth behaviour.
- **Session revocation lag.** The signed `session_data` cookie caches the session for up to 5 minutes, so a revoked session can keep working until the cache expires. Procedures that must see the current state read the session fresh. A password reset does not revoke other sessions while `revoke_sessions_on_password_reset` is `false`.

## App environment variables

Set per environment in Vercel (locally in `apps/web/.env.local`), never committed. List both names in `apps/web/.env.example`:

- `NEON_AUTH_BASE_URL`: the branch's Auth URL. Each branch has its own; development and production must not share one.
- `NEON_AUTH_COOKIE_SECRET`: at least 32 characters, distinct per environment.

## Checking

Neon MCP `get_neon_auth_config` with `project_id` `square-firefly-79169780` and the branch ID, then compare every row of the table above.

## Changing

Any of:

- **Neon Console**: the Auth page of the branch.
- **Neon MCP**: `update_auth_email_and_password`, `update_auth_plugins_magic_link`, `update_auth_plugins_organization`, `update_auth_config`, `add_auth_trusted_domain`, `update_auth_allow_localhost`, `update_auth_oauth_provider`.
- **Neon API**.

Pass the branch ID explicitly every time. Production changes are made by the project owner at deploy time; update the table here in the same change.

## Pre-deploy checklist (production)

- [ ] Database set up per [packages/db/README.md](../packages/db/README.md) "Production database setup" (migrations, `app_runtime`, pooled `DATABASE_URL`).
- [ ] Own Google OAuth client created: Authorized JavaScript origins hold the production app origin; redirect URI `{NEON_AUTH_BASE_URL}/callback/google` uses the production branch's Auth URL; client ID and secret set on the Google provider.
- [ ] Trusted domains contain the production dashboard domain(s) and nothing else.
- [ ] `allow_localhost` is `false`.
- [ ] Application name is `Milo`.
- [ ] Email + password, verification (`otp`, required on sign-up, not on sign-in) match the table.
- [ ] Magic link enabled, 15 minutes, `disable_sign_up` `true`.
- [ ] Organization and phone number plugins disabled; webhook off; logs export enabled.
- [ ] Open items decided or consciously left at defaults.
- [ ] Vercel production has its own `NEON_AUTH_BASE_URL` and `NEON_AUTH_COOKIE_SECRET`.
- [ ] `get_neon_auth_config` on the production branch matches every row above.
- [ ] Sign-up with email, verification code, password reset, magic link and Google each tested once on production.
