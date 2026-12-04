import { safe } from "@orpc/client";
import { redirect } from "next/navigation";
import { cache } from "react";

import { getServerSession } from "@/lib/auth/session";
import { client } from "@/lib/orpc/client";
import type { Session } from "@/server/context";

// Where a request belongs after authentication. The single source of the
// routing rules; call these from async Server Components rendered inside
// <Suspense> (they read cookies). Membership is looked up through the
// `dashboard.workspace.get` procedure, like any other data.

export type AuthDestination =
  | "/auth/sign-in"
  | `/auth/verify-email?email=${string}`
  | "/onboarding"
  | "/dashboard";

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  /** The account's photo, when the sign-in provider gives one (Google). */
  image: string | null;
};

/**
 * The session, re-read from Neon Auth when the cached copy says the email is
 * unverified (the session_data cookie can be up to 5 minutes old, so it may
 * predate verification).
 */
async function getCurrentSession(): Promise<Session | null> {
  const session = await getServerSession();
  if (session && !session.user.emailVerified) {
    return getServerSession({ fresh: true });
  }
  return session;
}

function verifyEmailPath(email: string): AuthDestination {
  return `/auth/verify-email?email=${encodeURIComponent(email)}`;
}

// Memoized per request: the dashboard layout and page gates both call it.
const resolve = cache(async function resolve(): Promise<{
  destination: AuthDestination;
  user: AuthUser | null;
}> {
  const session = await getCurrentSession();
  if (!session) return { destination: "/auth/sign-in", user: null };

  const { id, name, email, image } = session.user;
  const user = { id, name, email, image: image ?? null };
  if (!session.user.emailVerified) {
    return { destination: verifyEmailPath(email), user };
  }

  const { error, definedError } = await safe(client.dashboard.workspace.get());
  if (!error) return { destination: "/dashboard", user };
  switch (definedError?.code) {
    case "NO_WORKSPACE":
      return { destination: "/onboarding", user };
    case "UNAUTHORIZED":
      return { destination: "/auth/sign-in", user: null };
    case "EMAIL_NOT_VERIFIED":
      return { destination: verifyEmailPath(email), user };
    default:
      throw error;
  }
});

export async function getAuthDestination(): Promise<AuthDestination> {
  return (await resolve()).destination;
}

/**
 * For public auth pages: a signed-in owner who has somewhere to go
 * (/onboarding or /dashboard) is sent there. Signed-out visitors and
 * unverified sessions stay, so the verify-email page and the sign-in page
 * never redirect to themselves.
 */
export async function redirectIfSignedIn(): Promise<void> {
  const destination = await getAuthDestination();
  if (destination === "/onboarding" || destination === "/dashboard") {
    redirect(destination);
  }
}

/** Signed in, verified, no workspace yet; otherwise redirects. */
export async function requireOnboardingUser(): Promise<AuthUser> {
  const { destination, user } = await resolve();
  if (destination !== "/onboarding" || !user) redirect(destination);
  return user;
}

/** Signed in, verified, with a workspace; otherwise redirects. */
export async function requireDashboardUser(): Promise<AuthUser> {
  const { destination, user } = await resolve();
  if (destination !== "/dashboard" || !user) redirect(destination);
  return user;
}
