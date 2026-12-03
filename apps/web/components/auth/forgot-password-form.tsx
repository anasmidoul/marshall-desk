"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";

import { authErrorMessage, callAuth, isTransportFailure } from "./auth-errors";
import { AuthHeading } from "./auth-heading";
import { describedBy } from "./field-a11y";
import { FormAlert } from "./form-alert";
import { emailOnlySchema, withEmail } from "./schemas";
import { SubmitButton } from "./submit-button";
import { useResetOnHide } from "./use-reset-on-hide";

type Values = z.input<typeof emailOnlySchema>;

/** `requestPasswordReset` is current; `forgetPassword.emailOtp` is its deprecated alias on older servers. */
function requestResetCode(email: string) {
  const emailOtp = authClient.emailOtp as Partial<typeof authClient.emailOtp>;
  if (typeof emailOtp.requestPasswordReset === "function") {
    return emailOtp.requestPasswordReset({ email });
  }
  return authClient.forgetPassword.emailOtp({ email });
}

export function ForgotPasswordForm() {
  const searchParams = useSearchParams();
  const defaultEmail = searchParams.get("email") ?? "";
  // A new ?email starts a fresh form.
  return (
    <ForgotPasswordFields key={defaultEmail} defaultEmail={defaultEmail} />
  );
}

function ForgotPasswordFields({ defaultEmail }: { defaultEmail: string }) {
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<Values, unknown, z.output<typeof emailOnlySchema>>({
    resolver: zodResolver(emailOnlySchema),
    defaultValues: { email: defaultEmail },
  });
  const { errors, isSubmitting } = form.formState;
  const pending = isSubmitting || navigating;

  useResetOnHide(() => {
    form.reset();
    setFormError(null);
  });

  async function onSubmit({ email }: z.output<typeof emailOnlySchema>) {
    setFormError(null);
    const { error } = await callAuth(() => requestResetCode(email));
    // Same next step whether or not the account exists.
    if (error && isTransportFailure(error)) {
      setFormError(authErrorMessage(error));
      return;
    }
    startNavigation(() =>
      router.push(withEmail("/auth/reset-password", email)),
    );
  }

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
      className="flex flex-col gap-6"
    >
      <FieldGroup variant="auth">
        <AuthHeading
          title="Reset your password"
          description="Enter your email and we'll send you a 6-digit code."
        />
        {formError ? <FormAlert tone="error">{formError}</FormAlert> : null}
        <Field data-invalid={!!errors.email || undefined}>
          <FieldLabel htmlFor="forgot-email">Email</FieldLabel>
          <Input
            variant="form"
            id="forgot-email"
            type="email"
            autoComplete="email"
            placeholder="you@business.com"
            {...describedBy("forgot-email", errors.email)}
            {...form.register("email")}
          />
          <FieldError id="forgot-email-error" errors={[errors.email]} />
        </Field>
        <Field>
          <SubmitButton pending={pending}>Send code</SubmitButton>
          <FieldDescription className="text-center">
            Remembered it? <Link href="/auth/sign-in">Back to sign in</Link>
          </FieldDescription>
        </Field>
      </FieldGroup>
    </form>
  );
}
