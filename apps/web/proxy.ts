import { auth } from "@/lib/auth/server";

// Redirect convenience only: every page and procedure re-checks the session.
// Besides redirecting signed-out requests to /auth/sign-in, the Neon Auth
// middleware completes Google and magic-link sign-ins: a return to /dashboard
// carrying `neon_auth_session_verifier` is exchanged for the session cookie
// here, which is why /dashboard is in the matcher. It also refreshes the
// signed session_data cookie.
export default auth.middleware({ loginUrl: "/auth/sign-in" });

export const config = {
  matcher: ["/dashboard/:path*", "/onboarding"],
};
