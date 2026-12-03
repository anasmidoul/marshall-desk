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
  FieldSeparator,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";

import { authErrorMessage, callAuth } from "./auth-errors";
import { AuthHeading } from "./auth-heading";
import { describedBy } from "./field-a11y";
import { FormAlert } from "./form-alert";
import { GoogleButton } from "./google-button";
import { signUpSchema, withEmail } from "./schemas";
import { PasswordInput } from "./password-input";
import { SubmitButton } from "./submit-button";
import { useResetOnHide } from "./use-reset-on-hide";

type Values = z.input<typeof signUpSchema>;

/** Codes some Better Auth setups return for a taken email; treated as success so existence never leaks. */
const EXISTING_ACCOUNT_CODES = new Set([
  "USER_ALREADY_EXISTS",
  "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
]);

export function SignUpForm() {
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<Values, unknown, z.output<typeof signUpSchema>>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { name: "", email: "", password: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const pending = isSubmitting || navigating;

  useResetOnHide(() => {
    form.reset();
    setFormError(null);
  });

  async function onSubmit(values: z.output<typeof signUpSchema>) {
    setFormError(null);
    const { error } = await callAuth(() => authClient.signUp.email(values));
    if (error && !EXISTING_ACCOUNT_CODES.has(error.code ?? "")) {
      setFormError(authErrorMessage(error));
      return;
    }
    // No session until the email is verified; the code is already on its way.
    // This page stays alive (hidden) after navigating; leave no password in it.
    form.reset();
    startNavigation(() =>
      router.push(withEmail("/auth/verify-email", values.email)),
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
          title="Create your account"
          description="Set up MarshallDesk for your business in a minute."
        />
        {formError ? <FormAlert tone="error">{formError}</FormAlert> : null}
        <Field data-invalid={!!errors.name || undefined}>
          <FieldLabel htmlFor="sign-up-name">Your name</FieldLabel>
          <Input
            variant="form"
            id="sign-up-name"
            autoComplete="name"
            placeholder="Your full name"
            maxLength={80}
            {...describedBy("sign-up-name", errors.name)}
            {...form.register("name")}
          />
          <FieldError id="sign-up-name-error" errors={[errors.name]} />
        </Field>
        <Field data-invalid={!!errors.email || undefined}>
          <FieldLabel htmlFor="sign-up-email">Email</FieldLabel>
          <Input
            variant="form"
            id="sign-up-email"
            type="email"
            autoComplete="email"
            placeholder="you@business.com"
            {...describedBy("sign-up-email", errors.email)}
            {...form.register("email")}
          />
          <FieldError id="sign-up-email-error" errors={[errors.email]} />
        </Field>
        <Field data-invalid={!!errors.password || undefined}>
          <FieldLabel htmlFor="sign-up-password">Password</FieldLabel>
          <PasswordInput
            id="sign-up-password"
            placeholder="Create a password"
            autoComplete="new-password"
            {...describedBy("sign-up-password", errors.password, {
              hint: true,
            })}
            {...form.register("password")}
          />
          {errors.password ? (
            <FieldError
              id="sign-up-password-error"
              errors={[errors.password]}
            />
          ) : (
            <FieldDescription id="sign-up-password-hint">
              At least 8 characters.
            </FieldDescription>
          )}
        </Field>
        <Field>
          <SubmitButton pending={pending}>Create account</SubmitButton>
        </Field>
        <FieldSeparator>Or</FieldSeparator>
        <Field>
          <GoogleButton disabled={pending} onError={setFormError} />
          <FieldDescription className="text-center">
            Already have an account? <Link href="/auth/sign-in">Sign in</Link>
          </FieldDescription>
        </Field>
      </FieldGroup>
    </form>
  );
}
