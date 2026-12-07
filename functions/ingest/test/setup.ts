import { fileURLToPath } from "node:url";

import { config } from "dotenv";

// Tests run against the Neon Development branch as the app role, with the
// same DATABASE_URL as `pnpm dev` (apps/web/.env.local, else packages/db/.env).
for (const file of [
  "../../../apps/web/.env.local",
  "../../../packages/db/.env",
]) {
  config({ path: fileURLToPath(new URL(file, import.meta.url)), quiet: true });
}

if (!process.env["DATABASE_URL"]) {
  throw new Error(
    "DATABASE_URL is not set: add it to apps/web/.env.local (Development branch, app role).",
  );
}
