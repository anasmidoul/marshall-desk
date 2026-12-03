import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { SignedInGate } from "@/components/auth/signed-in-gate";

export const metadata: Metadata = {
  title: "Reset your password · MarshallDesk",
};

export default function ForgotPasswordPage() {
  return (
    <>
      <Suspense fallback={null}>
        <SignedInGate />
      </Suspense>
      <Suspense fallback={<AuthFormSkeleton fields={1} />}>
        <ForgotPasswordForm />
      </Suspense>
    </>
  );
}
