import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton";
import { SignInForm } from "@/components/auth/sign-in-form";
import { SignedInGate } from "@/components/auth/signed-in-gate";

export const metadata: Metadata = { title: "Sign in · MarshallDesk" };

export default function SignInPage() {
  return (
    <>
      <Suspense fallback={null}>
        <SignedInGate />
      </Suspense>
      <Suspense fallback={<AuthFormSkeleton fields={2} />}>
        <SignInForm />
      </Suspense>
    </>
  );
}
