"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { authClient } from "@/lib/auth/client";

import { OTP_ERRORS, authErrorMessage, callAuth } from "./auth-errors";
import { AuthHeading } from "./auth-heading";
import { describedBy } from "./field-a11y";
import { FormAlert } from "./form-alert";
import { PasswordInput } from "./password-input";
import { choosePasswordSchema } from "./schemas";
import { SubmitButton } from "./submit-button";
import { useResetOnHide } from "./use-reset-on-hide";

type Values = z.input<typeof choosePasswordSchema>;

/** The last reset step: spends the accepted code on the new password. */
export function NewPasswordStep({
  email,
  code,
  onCodeRejected,
}: {
  email: string;
  code: string;
  onCodeRejected: (message: string) => void;
}) {
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<Values, unknown, z.output<typeof choosePasswordSchema>>({
    resolver: zodResolver(choosePasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const pending = isSubmitting || navigating;

  useResetOnHide(() => {
    form.reset();
    setFormError(null);
  });

  async function onSubmit({ password }: z.output<typeof choosePasswordSchema>) {
    setFormError(null);
    const { error } = await callAuth(() =>
      authClient.emailOtp.resetPassword({ email, otp: code, password }),
    );
    // The code can expire between the two steps.
    if (error && OTP_ERRORS.has(error.code ?? "")) {
      onCodeRejected(authErrorMessage(error));
      return;
    }
    if (error) {
      setFormError(authErrorMessage(error));
      return;
    }
    // This page stays alive (hidden) after navigating; leave no password in it.
    form.reset();
    startNavigation(() => router.push("/auth/sign-in?reset=1"));
  }

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
      className="flex flex-col gap-6"
    >
      <FieldGroup variant="auth">
        <AuthHeading
          title="Choose a new password"
          description={
            <>
              For <span className="font-medium text-foreground">{email}</span>.
            </>
          }
        />
        {formError ? <FormAlert tone="error">{formError}</FormAlert> : null}
        {/* Tells password managers which account the new password belongs to. */}
        <input
          type="email"
          autoComplete="username"
          value={email}
          readOnly
          hidden
        />
        <Field data-invalid={!!errors.password || undefined}>
          <FieldLabel htmlFor="reset-password">New password</FieldLabel>
          <PasswordInput
            id="reset-password"
            autoFocus
            placeholder="Create a new password"
            autoComplete="new-password"
            {...describedBy("reset-password", errors.password, { hint: true })}
            {...form.register("password")}
          />
          {errors.password ? (
            <FieldError id="reset-password-error" errors={[errors.password]} />
          ) : (
            <FieldDescription id="reset-password-hint">
              At least 8 characters.
            </FieldDescription>
          )}
        </Field>
        <Field data-invalid={!!errors.confirmPassword || undefined}>
          <FieldLabel htmlFor="reset-confirmPassword">
            Repeat new password
          </FieldLabel>
          <PasswordInput
            id="reset-confirmPassword"
            placeholder="Repeat your new password"
            autoComplete="new-password"
            {...describedBy("reset-confirmPassword", errors.confirmPassword)}
            {...form.register("confirmPassword")}
          />
          <FieldError
            id="reset-confirmPassword-error"
            errors={[errors.confirmPassword]}
          />
        </Field>
        <Field>
          <SubmitButton pending={pending}>Update password</SubmitButton>
          <FieldDescription className="text-center">
            Remembered it? <Link href="/auth/sign-in">Back to sign in</Link>
          </FieldDescription>
        </Field>
      </FieldGroup>
    </form>
  );
}
