import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { SignedInGate } from "@/components/auth/signed-in-gate";

export const metadata: Metadata = {
  title: "Choose a new password · MarshallDesk",
};

export default function ResetPasswordPage() {
  return (
    <>
      <Suspense fallback={null}>
        <SignedInGate />
      </Suspense>
      <Suspense fallback={<AuthFormSkeleton fields={3} />}>
        <ResetPasswordForm />
      </Suspense>
    </>
  );
}
