import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton";
import { OnboardingGate } from "@/components/auth/onboarding-gate";

export const metadata: Metadata = {
  title: "Name your workspace · MarshallDesk",
};

export default function OnboardingPage() {
  return (
    <Suspense fallback={<AuthFormSkeleton fields={1} />}>
      <OnboardingGate />
    </Suspense>
  );
}
