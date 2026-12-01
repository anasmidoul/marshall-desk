import { requireOnboardingUser } from "@/lib/auth/routing";

import { OnboardingForm } from "./onboarding-form";

/**
 * Signed in, verified, no workspace yet: show the form. Anyone else is redirected.
 * Reads the session, so render it inside `<Suspense>`.
 */
export async function OnboardingGate() {
  const { email } = await requireOnboardingUser();
  return <OnboardingForm email={email} />;
}
