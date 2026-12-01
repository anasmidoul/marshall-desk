import { redirectIfSignedIn } from "@/lib/auth/routing";

/**
 * Sends a signed-in visitor of a public auth page to where they belong.
 * Reads the session, so render it inside `<Suspense>`.
 */
export async function SignedInGate() {
  await redirectIfSignedIn();
  return null;
}
