import type { Metadata } from "next";
import { Suspense } from "react";

import { SignUpForm } from "@/components/auth/sign-up-form";
import { SignedInGate } from "@/components/auth/signed-in-gate";

export const metadata: Metadata = {
  title: "Create your account · MarshallDesk",
};

export default function SignUpPage() {
  return (
    <>
      <Suspense fallback={null}>
        <SignedInGate />
      </Suspense>
      <SignUpForm />
    </>
  );
}
