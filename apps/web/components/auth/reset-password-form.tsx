"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import type { z } from "zod";

import { buttonVariants } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";

import { OTP_ERRORS, authErrorMessage, callAuth } from "./auth-errors";
import { AuthHeading } from "./auth-heading";
import { describedBy } from "./field-a11y";
import { FormAlert } from "./form-alert";
import { OtpInput } from "./otp-input";
import { emailSchema, resetPasswordSchema, withEmail } from "./schemas";
import { SubmitButton } from "./submit-button";
import { useResetOnHide } from "./use-reset-on-hide";

type Values = z.input<typeof resetPasswordSchema>;

export function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const emailParam = emailSchema.safeParse(searchParams.get("email") ?? "");
  const knownEmail = emailParam.success ? emailParam.data : null;
  // A new ?email starts a fresh form.
  return <ResetPasswordFields key={knownEmail ?? ""} knownEmail={knownEmail} />;
}

function ResetPasswordFields({ knownEmail }: { knownEmail: string | null }) {
  const router = useRouter();

  const [navigating, startNavigation] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const [needsNewCode, setNeedsNewCode] = useState(false);

  const form = useForm<Values, unknown, z.output<typeof resetPasswordSchema>>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: {
      email: knownEmail ?? "",
      otp: "",
      password: "",
      confirmPassword: "",
    },
  });
  const { errors, isSubmitting } = form.formState;
  const pending = isSubmitting || navigating;

  useResetOnHide(() => {
    form.reset();
    setFormError(null);
    setNeedsNewCode(false);
  });
  const requestNewCodeHref = withEmail(
    "/auth/forgot-password",
    useWatch({ control: form.control, name: "email" }) ?? "",
  );

  async function onSubmit({
    email,
    otp,
    password,
  }: z.output<typeof resetPasswordSchema>) {
    setFormError(null);
    setNeedsNewCode(false);
    const { error } = await callAuth(() =>
      authClient.emailOtp.resetPassword({ email, otp, password }),
    );
    if (error && OTP_ERRORS.has(error.code ?? "")) {
      form.setError("otp", { message: authErrorMessage(error) });
      setNeedsNewCode(error.code !== "INVALID_OTP");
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
      <FieldGroup>
        <AuthHeading
          title="Choose a new password"
          description={
            knownEmail ? (
              <>
                If an account exists for{" "}
                <span className="font-medium text-foreground">
                  {knownEmail}
                </span>
                , we&apos;ve sent it a 6-digit code.{" "}
                <Link
                  href="/auth/forgot-password"
                  className={buttonVariants({
                    variant: "link",
                    size: "inline",
                  })}
                >
                  Use a different email
                </Link>
              </>
            ) : (
              "Enter your email and the 6-digit code we sent to it."
            )
          }
        />
        {formError ? <FormAlert tone="error">{formError}</FormAlert> : null}
        {knownEmail ? null : (
          <Field data-invalid={!!errors.email || undefined}>
            <FieldLabel htmlFor="reset-email">Email</FieldLabel>
            <Input
              id="reset-email"
              type="email"
              autoComplete="email"
              placeholder="you@business.com"
              {...describedBy("reset-email", errors.email)}
              {...form.register("email")}
            />
            <FieldError id="reset-email-error" errors={[errors.email]} />
          </Field>
        )}
        <Field data-invalid={!!errors.otp || undefined}>
          <FieldLabel htmlFor="reset-otp">Code</FieldLabel>
          <Controller
            control={form.control}
            name="otp"
            render={({ field }) => (
              <OtpInput
                id="reset-otp"
                autoFocus={!!knownEmail}
                {...describedBy("reset-otp", errors.otp)}
                {...field}
              />
            )}
          />
          <FieldError id="reset-otp-error" errors={[errors.otp]} />
          {needsNewCode ? (
            <FieldDescription>
              <Link href={requestNewCodeHref}>Request a new code</Link>
            </FieldDescription>
          ) : null}
        </Field>
        <Field data-invalid={!!errors.password || undefined}>
          <FieldLabel htmlFor="reset-password">New password</FieldLabel>
          <Input
            id="reset-password"
            type="password"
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
          <Input
            id="reset-confirmPassword"
            type="password"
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
            No code? <Link href={requestNewCodeHref}>Request a new one</Link>
          </FieldDescription>
        </Field>
      </FieldGroup>
    </form>
  );
}
