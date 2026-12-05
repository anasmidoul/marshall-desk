import { NextResponse, type NextRequest } from "next/server";

import { auth } from "@/lib/auth/server";
import { embedPolicy } from "@/server/embed-csp";

// Redirect convenience only: every page and procedure re-checks the session.
// Besides redirecting signed-out requests to /auth/sign-in, the Neon Auth
// middleware completes Google and magic-link sign-ins: a return to /dashboard
// carrying `neon_auth_session_verifier` is exchanged for the session cookie
// here, which is why /dashboard is in the matcher. It also refreshes the
// signed session_data cookie.
const authMiddleware = auth.middleware({ loginUrl: "/auth/sign-in" });

const EMBED_PATH = /^\/embed\/([^/]+)\/?$/;

export default async function proxy(request: NextRequest) {
  const embed = EMBED_PATH.exec(request.nextUrl.pathname);
  if (embed) {
    // The widget iframe: no auth, but it may only be framed by the
    // workspace's allowed domains (server/embed-policy.ts). Never
    // X-Frame-Options: it can't list several origins.
    const policy = await embedPolicy(embed[1]);
    if (policy.unknownKey) {
      return new NextResponse("Not found", {
        status: 404,
        headers: {
          "Content-Security-Policy": policy.contentSecurityPolicy,
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
    }
    const response = NextResponse.next();
    response.headers.set(
      "Content-Security-Policy",
      policy.contentSecurityPolicy,
    );
    return response;
  }
  return authMiddleware(request);
}

export const config = {
  matcher: ["/dashboard/:path*", "/onboarding", "/embed/:widgetKey"],
};
