"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { ForgotPasswordForm } from "./forgot-password-form";
import { NewPasswordStep } from "./new-password-step";
import { ResetCodeStep } from "./reset-code-step";
import { emailSchema } from "./schemas";
import { useResetOnHide } from "./use-reset-on-hide";

/**
 * Password reset, one thing at a time: the email (`/auth/forgot-password`, or
 * here when the URL has none), then the code, then the new password. The
 * accepted code stays in memory only, so a reload asks for it again.
 */
export function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const email = emailSchema.safeParse(searchParams.get("email") ?? "");
  if (!email.success) return <ForgotPasswordForm />;
  // A new ?email starts a fresh flow.
  return <ResetPasswordSteps key={email.data} email={email.data} />;
}

function ResetPasswordSteps({ email }: { email: string }) {
  const [code, setCode] = useState<string | null>(null);
  /** Why the owner was sent back from the password step. */
  const [rejection, setRejection] = useState<string | null>(null);

  useResetOnHide(() => {
    setCode(null);
    setRejection(null);
  });

  if (code === null) {
    return (
      <ResetCodeStep
        email={email}
        rejection={rejection}
        onAccepted={(accepted) => {
          setRejection(null);
          setCode(accepted);
        }}
      />
    );
  }
  return (
    <NewPasswordStep
      email={email}
      code={code}
      onCodeRejected={(message) => {
        setRejection(message);
        setCode(null);
      }}
    />
  );
}
