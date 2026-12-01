import { z } from "zod";

// Server-only environment, validated once at module load. `createNeonAuth`
// throws without a cookie secret, so `next build` needs these variables too
// (in .env.local locally, in the platform's build environment on Vercel).
// DATABASE_URL is read by @marshal-desk/db on first query.
const serverEnvSchema = z.object({
  NEON_AUTH_BASE_URL: z.url(),
  NEON_AUTH_COOKIE_SECRET: z
    .string()
    .min(32, "NEON_AUTH_COOKIE_SECRET must be at least 32 characters."),
});

const parsed = serverEnvSchema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(
    `Invalid server environment:\n${z.prettifyError(parsed.error)}`,
  );
}

export const env = parsed.data;
