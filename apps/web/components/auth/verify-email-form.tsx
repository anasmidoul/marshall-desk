"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import type { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth/client";

import {
  OTP_ERRORS,
  authErrorMessage,
  callAuth,
  isTransportFailure,
} from "./auth-errors";
import { AuthHeading } from "./auth-heading";
import { describedBy } from "./field-a11y";
import { FormAlert } from "./form-alert";
import { OtpInput } from "./otp-input";
import { emailSchema, verifyEmailSchema } from "./schemas";
import { SubmitButton } from "./submit-button";
import { useResendCooldown } from "./use-resend-cooldown";
import { useResetOnHide } from "./use-reset-on-hide";

type Values = z.input<typeof verifyEmailSchema>;

const RESEND_COOLDOWN_SECONDS = 45;

export function VerifyEmailForm() {
  const searchParams = useSearchParams();
  const emailParam = emailSchema.safeParse(searchParams.get("email") ?? "");
  const knownEmail = emailParam.success ? emailParam.data : null;
  // A new ?email starts a fresh form (and a fresh resend countdown).
  return <VerifyEmailFields key={knownEmail ?? ""} knownEmail={knownEmail} />;
}

function VerifyEmailFields({ knownEmail }: { knownEmail: string | null }) {
  const router = useRouter();

  const [navigating, startNavigation] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  // A code was just sent when we arrive with an email (sign-up or unverified sign-in).
  const cooldown = useResendCooldown(RESEND_COOLDOWN_SECONDS, !!knownEmail);

  const form = useForm<Values, unknown, z.output<typeof verifyEmailSchema>>({
    resolver: zodResolver(verifyEmailSchema),
    defaultValues: { email: knownEmail ?? "", otp: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const pending = isSubmitting || navigating;

  useResetOnHide(() => {
    form.reset();
    setFormError(null);
    setNotice(null);
  });

  async function onSubmit({ email, otp }: z.output<typeof verifyEmailSchema>) {
    setFormError(null);
    setNotice(null);
    const { error } = await callAuth(() =>
      authClient.emailOtp.verifyEmail({ email, otp }),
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
    // Verifying signs the owner in; onboarding comes next.
    form.reset();
    startNavigation(() => {
      router.push("/onboarding");
      router.refresh();
    });
  }

  async function resend() {
    setFormError(null);
    setNotice(null);
    if (!(await form.trigger("email"))) return;
    const email = emailSchema.parse(form.getValues("email"));
    setResending(true);
    const { error } = await callAuth(() =>
      authClient.emailOtp.sendVerificationOtp({
        email,
        type: "email-verification",
      }),
    );
    setResending(false);
    if (error && isTransportFailure(error)) {
      setFormError(authErrorMessage(error));
      return;
    }
    form.clearErrors("otp");
    form.setValue("otp", "");
    setNotice(`We've sent a new code to ${email}.`);
    cooldown.start();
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
            knownEmail ? (
              <>
                We sent a 6-digit code to{" "}
                <span className="font-medium text-foreground">
                  {knownEmail}
                </span>
                . It expires in 5 minutes.
              </>
            ) : (
              "Enter the email you signed up with and the 6-digit code we sent to it."
            )
          }
        />
        {formError ? <FormAlert tone="error">{formError}</FormAlert> : null}
        {notice ? <FormAlert tone="success">{notice}</FormAlert> : null}
        {knownEmail ? null : (
          <Field data-invalid={!!errors.email || undefined}>
            <FieldLabel htmlFor="verify-email">Email</FieldLabel>
            <Input
              variant="form"
              id="verify-email"
              type="email"
              autoComplete="email"
              placeholder="you@business.com"
              {...describedBy("verify-email", errors.email)}
              {...form.register("email")}
            />
            <FieldError id="verify-email-error" errors={[errors.email]} />
          </Field>
        )}
        <Field data-invalid={!!errors.otp || undefined}>
          <FieldLabel htmlFor="verify-otp">Verification code</FieldLabel>
          <Controller
            control={form.control}
            name="otp"
            render={({ field }) => (
              <OtpInput
                id="verify-otp"
                autoFocus={!!knownEmail}
                {...describedBy("verify-otp", errors.otp)}
                {...field}
              />
            )}
          />
          <FieldError id="verify-otp-error" errors={[errors.otp]} />
        </Field>
        <Field>
          <SubmitButton pending={pending}>Verify email</SubmitButton>
          <Button
            type="button"
            variant="ghost"
            size="form"
            disabled={pending || resending || cooldown.remaining > 0}
            aria-busy={resending || undefined}
            onClick={resend}
          >
            {resending ? <Spinner data-icon="inline-start" /> : null}
            {cooldown.remaining > 0
              ? `Resend code in ${cooldown.remaining}s`
              : "Resend code"}
          </Button>
          <FieldDescription className="text-center">
            Wrong email? <Link href="/auth/sign-up">Start again</Link>
          </FieldDescription>
          <FieldDescription className="text-center">
            Already have an account? <Link href="/auth/sign-in">Sign in</Link>
          </FieldDescription>
        </Field>
      </FieldGroup>
    </form>
  );
}
