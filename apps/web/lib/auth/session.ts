import { createAuthServer, extractNeonAuthCookies } from "@neon/auth/server";
import { cookies, headers } from "next/headers";

import { env } from "@/lib/env";
import type { Session } from "@/server/context";

// Reads the Neon Auth session for the current request.
//
// Same as `auth.getSession()` from `createNeonAuth`, with one difference: when
// the upstream call returns Set-Cookie (session refresh, new session_data
// cache), `auth.getSession()` writes it with `cookies().set`, which throws in
// a Server Component. Here such writes are dropped when the request can't
// set cookies; the proxy and the /api/auth handler refresh them instead.
const sessionServer = createAuthServer({
  baseUrl: env.NEON_AUTH_BASE_URL,
  cookieSecret: env.NEON_AUTH_COOKIE_SECRET,
  async context() {
    const cookieStore = await cookies();
    const headerStore = await headers();
    return {
      getCookies: () => extractNeonAuthCookies(headerStore),
      setCookie(name, value, options) {
        try {
          cookieStore.set(name, value, options);
        } catch {
          // Read-only cookies (Server Component render): skip the write.
        }
      },
      getHeader: (name) => headerStore.get(name),
      getOrigin: () =>
        headerStore.get("origin") ??
        headerStore.get("referer")?.split("/").slice(0, 3).join("/") ??
        "",
      getFramework: () => "nextjs",
    };
  },
});

/**
 * The signed-in user, or null.
 *
 * By default this may be served from the signed session_data cookie (up to
 * 5 minutes old). Pass `{ fresh: true }` where a stale value matters, such as
 * `emailVerified` right after verification: it skips the cookie cache and
 * asks Neon Auth.
 */
export async function getServerSession(options?: {
  fresh?: boolean;
}): Promise<Session | null> {
  const { data, error } = await sessionServer.getSession(
    options?.fresh ? { query: { disableCookieCache: "true" } } : undefined,
  );
  if (error || !data?.user || !data.session) return null;
  const { id, name, email, emailVerified, image } = data.user;
  return { user: { id, name, email, emailVerified, image } };
}
