"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth/client";

import { authErrorMessage, callAuth, isTransportFailure } from "./auth-errors";
import { AuthHeading } from "./auth-heading";
import { describedBy } from "./field-a11y";
import { FormAlert } from "./form-alert";
import { GoogleButton } from "./google-button";
import { absoluteUrl, signInSchema, withEmail } from "./schemas";
import { PasswordInput } from "./password-input";
import { SubmitButton } from "./submit-button";
import { useResetOnHide } from "./use-reset-on-hide";

type Values = z.input<typeof signInSchema>;

const MAGIC_LINK_SENT =
  "If an account exists for that email, we've sent a sign-in link.";
const LINK_FAILED =
  "That sign-in link is invalid or has expired. Request a new one.";
const GOOGLE_FAILED = "Google sign-in didn't finish. Try again.";

/**
 * The banner for `?error=`. Google returns `error=google` (our
 * `errorCallbackURL`); any other value comes from a magic link, where Better
 * Auth replaces our value with its own code (`INVALID_TOKEN`,
 * `new_user_signup_disabled`, ...). Those all get one message, so the code is
 * never echoed and never reveals whether an account exists.
 */
function errorBanner(error: string | null) {
  if (!error) return null;
  return error === "google" ? GOOGLE_FAILED : LINK_FAILED;
}

export function SignInForm() {
  const searchParams = useSearchParams();
  // A new URL (another ?email or ?error) starts a fresh form.
  return (
    <SignInFields
      key={searchParams.toString()}
      defaultEmail={searchParams.get("email") ?? ""}
      banner={errorBanner(searchParams.get("error"))}
      passwordReset={searchParams.get("reset") === "1"}
    />
  );
}

function SignInFields({
  defaultEmail,
  banner,
  passwordReset,
}: {
  defaultEmail: string;
  banner: string | null;
  passwordReset: boolean;
}) {
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [magicPending, setMagicPending] = useState(false);

  const form = useForm<Values, unknown, z.output<typeof signInSchema>>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: defaultEmail, password: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const busy = isSubmitting || navigating || magicPending;

  useResetOnHide(() => {
    form.reset();
    setFormError(null);
    setNotice(null);
  });

  async function onSubmit({ email, password }: z.output<typeof signInSchema>) {
    setFormError(null);
    setNotice(null);
    const { error } = await callAuth(() =>
      authClient.signIn.email({ email, password }),
    );
    if (error?.code === "EMAIL_NOT_VERIFIED") {
      form.resetField("password");
      await callAuth(() =>
        authClient.emailOtp.sendVerificationOtp({
          email,
          type: "email-verification",
        }),
      );
      startNavigation(() =>
        router.push(withEmail("/auth/verify-email", email)),
      );
      return;
    }
    if (error) {
      setFormError(authErrorMessage(error));
      return;
    }
    // This page stays alive (hidden) after navigating; leave no password in it
    // (the rest is cleared when the page is hidden).
    form.resetField("password");
    startNavigation(() => {
      router.push("/dashboard");
      router.refresh();
    });
  }

  async function sendMagicLink() {
    setFormError(null);
    setNotice(null);
    form.clearErrors("password");
    if (!(await form.trigger("email"))) return;
    const email = signInSchema.shape.email.parse(form.getValues("email"));

    setMagicPending(true);
    const { error } = await callAuth(() =>
      authClient.signIn.magicLink({
        email,
        callbackURL: absoluteUrl("/dashboard"),
        errorCallbackURL: absoluteUrl("/auth/sign-in?error=link"),
      }),
    );
    setMagicPending(false);
    // The wording never depends on whether the account exists.
    if (error && isTransportFailure(error)) {
      setFormError(authErrorMessage(error));
      return;
    }
    setNotice(MAGIC_LINK_SENT);
  }

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
      className="flex flex-col gap-6"
    >
      <FieldGroup variant="auth">
        <AuthHeading
          title="Sign in to MarshallDesk"
          description="Enter your email below to sign in to your workspace."
        />
        {banner && !formError && !notice ? (
          <FormAlert tone="error">{banner}</FormAlert>
        ) : null}
        {passwordReset && !banner && !formError && !notice ? (
          <FormAlert tone="success">
            Password updated. Sign in with your new password.
          </FormAlert>
        ) : null}
        {formError ? <FormAlert tone="error">{formError}</FormAlert> : null}
        {notice ? <FormAlert tone="success">{notice}</FormAlert> : null}
        <Field data-invalid={!!errors.email || undefined}>
          <FieldLabel htmlFor="sign-in-email">Email</FieldLabel>
          <Input
            variant="form"
            id="sign-in-email"
            type="email"
            autoComplete="email"
            placeholder="you@business.com"
            {...describedBy("sign-in-email", errors.email)}
            {...form.register("email")}
          />
          <FieldError id="sign-in-email-error" errors={[errors.email]} />
        </Field>
        <Field data-invalid={!!errors.password || undefined}>
          <div className="flex items-center">
            <FieldLabel htmlFor="sign-in-password">Password</FieldLabel>
            <Link
              href="/auth/forgot-password"
              className={buttonVariants({
                variant: "link",
                size: "inline",
                className: "ml-auto",
              })}
            >
              Forgot your password?
            </Link>
          </div>
          <PasswordInput
            id="sign-in-password"
            placeholder="Enter your password"
            autoComplete="current-password"
            {...describedBy("sign-in-password", errors.password)}
            {...form.register("password")}
          />
          <FieldError id="sign-in-password-error" errors={[errors.password]} />
        </Field>
        <Field>
          <SubmitButton pending={isSubmitting || navigating} disabled={busy}>
            Sign in
          </SubmitButton>
          <Button
            type="button"
            variant="ghost"
            size="form"
            disabled={busy}
            aria-busy={magicPending || undefined}
            onClick={sendMagicLink}
          >
            {magicPending ? <Spinner data-icon="inline-start" /> : null}
            Email me a sign-in link
          </Button>
        </Field>
        <FieldSeparator>Or</FieldSeparator>
        <Field>
          <GoogleButton disabled={busy} onError={setFormError} />
          <FieldDescription className="text-center">
            New to MarshallDesk?{" "}
            <Link href="/auth/sign-up">Create an account</Link>
          </FieldDescription>
        </Field>
      </FieldGroup>
    </form>
  );
}
