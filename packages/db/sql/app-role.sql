-- Least-privilege application role for MarshallDesk (ADR 0005).
--
-- Run as the database owner role (neondb_owner), connected to the intended
-- branch only (Development first, then Production). Check the host before
-- running: this file must never be run against a branch other than the one
-- you mean to set up. Production order: packages/db/README.md.
--
-- Create app_runtime with SQL as below, NOT through the Neon API or Console:
-- roles created there are members of neon_superuser, which defeats the point.
--
-- Usage (the password never appears in this file or in shell history):
--   read -rs APP_PW
--   psql "$DIRECT_URL" -v app_password="$APP_PW" -f packages/db/sql/app-role.sql
--   unset APP_PW
-- Then build DATABASE_URL from the branch's pooled host with user app_runtime.
--
-- Safe to re-run: an existing app_runtime gets the new password (rotation)
-- and the grants are re-applied. Safe before or after the first
-- `prisma migrate deploy`, but run it again after that first deploy so step 6
-- revokes access to the migration history table it creates.
--
-- Known, accepted gap: PUBLIC holds TEMP on the database (a Postgres default),
-- so app_runtime can create temporary tables. They are private to its own
-- session and hold no workspace data.

\set ON_ERROR_STOP on

\if :{?app_password}
\else
  \echo 'Set the password: psql ... -v app_password="$APP_PW" -f packages/db/sql/app-role.sql'
  -- Fail (non-zero exit under ON_ERROR_STOP) rather than \quit, which exits 0.
  DO $$ BEGIN RAISE EXCEPTION 'app_password is not set'; END $$;
\endif

-- The password is sent in the CREATE/ALTER ROLE statement. Postgres logs a
-- failing statement (log_min_error_statement) and, with log_statement = ddl or
-- all, every one: keep those settings at their defaults while running this, or
-- pass a pre-hashed SCRAM-SHA-256 verifier as app_password instead.

BEGIN;

-- 0. An existing app_runtime must still be least-privilege: no role
--    memberships (neon_superuser or any other) and no elevated attributes.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_auth_members m
    JOIN pg_roles r ON r.oid = m.member
    WHERE r.rolname = 'app_runtime'
  ) THEN
    RAISE EXCEPTION 'app_runtime is a member of another role (e.g. neon_superuser). Drop it and re-run this script.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname = 'app_runtime'
      AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'app_runtime has elevated attributes. Drop it and re-run this script.';
  END IF;
END
$$;

-- 1. Role: can log in, nothing else; does not inherit privileges of roles it
--    may be granted. Created if missing, otherwise its password is rotated.
--    (psql variables are not expanded inside DO blocks, hence \gexec.)
SELECT CASE
  WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime')
    THEN format('ALTER ROLE app_runtime WITH LOGIN NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD %L', :'app_password')
  ELSE format('CREATE ROLE app_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD %L', :'app_password')
END
\gexec

-- 2. Connect and use the public schema (no CREATE: schema changes go through migrations).
GRANT CONNECT ON DATABASE neondb TO app_runtime;
GRANT USAGE ON SCHEMA public TO app_runtime;

-- 3. DML on existing tables and sequences.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime;

-- 4. USAGE on the app's enum types (workspace_role, ...). PUBLIC already has
--    USAGE on types by default; granted explicitly to state the intent.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT format('%I.%I', n.nspname, ty.typname) AS name
    FROM pg_type ty
    JOIN pg_namespace n ON n.oid = ty.typnamespace
    WHERE n.nspname = 'public' AND ty.typtype = 'e'
  LOOP
    EXECUTE format('GRANT USAGE ON TYPE %s TO app_runtime', t.name);
  END LOOP;
END
$$;

-- 5. Same for tables, sequences and types the owner creates in future migrations.
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT USAGE ON TYPES TO app_runtime;

-- 6. The app has no business with migration history. Default privileges
--    (step 5) grant it on creation, so this runs whenever the table exists;
--    re-run the script after the first `prisma migrate deploy` or if the
--    table is ever recreated.
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON TABLE public._prisma_migrations FROM app_runtime;
  END IF;
END
$$;

COMMIT;
