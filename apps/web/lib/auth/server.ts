import { createNeonAuth } from "@neon/auth/next/server";

import { env } from "@/lib/env";

/**
 * Neon Auth server instance: `auth.handler()` for /api/auth/[...path],
 * `auth.middleware()` for proxy.ts. To read the session in Server Components
 * and procedures, use `getServerSession` from `@/lib/auth/session` instead.
 */
export const auth = createNeonAuth({
  baseUrl: env.NEON_AUTH_BASE_URL,
  cookies: { secret: env.NEON_AUTH_COOKIE_SECRET },
});
