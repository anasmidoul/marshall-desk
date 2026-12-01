import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton";
import { VerifyEmailForm } from "@/components/auth/verify-email-form";
import { SignedInGate } from "@/components/auth/signed-in-gate";

export const metadata: Metadata = { title: "Verify your email · MarshallDesk" };

export default function VerifyEmailPage() {
  return (
    <>
      <Suspense fallback={null}>
        <SignedInGate />
      </Suspense>
      <Suspense fallback={<AuthFormSkeleton fields={1} />}>
        <VerifyEmailForm />
      </Suspense>
    </>
  );
}
