"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import type { z } from "zod";

import { buttonVariants } from "@/components/ui/button";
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
import { OtpInput } from "./otp-input";
import { resetCodeSchema, withEmail } from "./schemas";
import { SubmitButton } from "./submit-button";
import { useResetOnHide } from "./use-reset-on-hide";

type Values = z.input<typeof resetCodeSchema>;

/** Checks the emailed code without using it up; the password step spends it. */
export function ResetCodeStep({
  email,
  rejection,
  onAccepted,
}: {
  email: string;
  rejection: string | null;
  onAccepted: (code: string) => void;
}) {
  const [formError, setFormError] = useState<string | null>(rejection);

  const form = useForm<Values, unknown, z.output<typeof resetCodeSchema>>({
    resolver: zodResolver(resetCodeSchema),
    defaultValues: { otp: "" },
  });
  const { errors, isSubmitting } = form.formState;

  useResetOnHide(() => {
    form.reset();
    setFormError(null);
  });

  async function onSubmit({ otp }: z.output<typeof resetCodeSchema>) {
    setFormError(null);
    const { error } = await callAuth(() =>
      authClient.emailOtp.checkVerificationOtp({
        email,
        otp,
        type: "forget-password",
      }),
    );
    if (error && OTP_ERRORS.has(error.code ?? "")) {
      form.setError("otp", { message: authErrorMessage(error) });
      if (error.code !== "INVALID_OTP") form.setValue("otp", "");
      return;
    }
    if (error) {
      setFormError(authErrorMessage(error));
      return;
    }
    onAccepted(otp);
  }

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
      className="flex flex-col gap-6"
    >
      <FieldGroup variant="auth">
        <AuthHeading
          title="Check your email"
          description={
            <>
              If an account exists for{" "}
              <span className="font-medium text-foreground">{email}</span>,
              we&apos;ve sent it a 6-digit code.{" "}
              <Link
                href="/auth/forgot-password"
                className={buttonVariants({ variant: "link", size: "inline" })}
              >
                Use a different email
              </Link>
            </>
          }
        />
        {formError ? <FormAlert tone="error">{formError}</FormAlert> : null}
        <Field data-invalid={!!errors.otp || undefined}>
          <FieldLabel htmlFor="reset-otp">Code</FieldLabel>
          <Controller
            control={form.control}
            name="otp"
            render={({ field }) => (
              <OtpInput
                id="reset-otp"
                autoFocus
                {...describedBy("reset-otp", errors.otp)}
                {...field}
              />
            )}
          />
          <FieldError id="reset-otp-error" errors={[errors.otp]} />
        </Field>
        <Field>
          <SubmitButton pending={isSubmitting}>Continue</SubmitButton>
          <FieldDescription className="text-center">
            No code?{" "}
            <Link href={withEmail("/auth/forgot-password", email)}>
              Request a new one
            </Link>
          </FieldDescription>
        </Field>
      </FieldGroup>
    </form>
  );
}
