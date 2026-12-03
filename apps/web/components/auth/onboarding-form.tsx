"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { createWorkspaceInputSchema } from "@marshal-desk/contract";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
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
import { GENERIC_ERROR, NETWORK_ERROR } from "@/lib/errors";
import { orpc } from "@/lib/orpc/client";

import { AuthHeading } from "./auth-heading";
import { describedBy } from "./field-a11y";
import { FormAlert } from "./form-alert";
import { SubmitButton } from "./submit-button";
import { useSignOut } from "./use-sign-out";

type Values = z.input<typeof createWorkspaceInputSchema>;

function errorCode(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: unknown }).code)
    : null;
}

/**
 * Names the owner's workspace; the dashboard opens once it exists. Shows who
 * is signed in, with a way out for the wrong account.
 */
export function OnboardingForm({ email }: { email: string }) {
  const router = useRouter();
  const signOut = useSignOut();
  const [navigating, startNavigation] = useTransition();

  const form = useForm<
    Values,
    unknown,
    z.output<typeof createWorkspaceInputSchema>
  >({
    resolver: zodResolver(createWorkspaceInputSchema),
    defaultValues: { name: "" },
  });
  const { errors } = form.formState;

  const createWorkspace = useMutation(
    orpc.onboarding.createWorkspace.mutationOptions({
      onSuccess: () =>
        startNavigation(() => {
          router.push("/dashboard");
          router.refresh();
        }),
      onError: (error) => {
        // The session ended or isn't verified: let the server gate route onward.
        const code = errorCode(error);
        if (code === "UNAUTHORIZED" || code === "EMAIL_NOT_VERIFIED") {
          startNavigation(() => router.refresh());
        }
      },
    }),
  );
  const pending = createWorkspace.isPending || navigating || signOut.pending;

  const failure = createWorkspace.error;
  const failureMessage = !failure
    ? null
    : errorCode(failure) === "BAD_REQUEST"
      ? "Check the business name and try again."
      : failure instanceof TypeError
        ? NETWORK_ERROR
        : GENERIC_ERROR;

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((values) => createWorkspace.mutate(values))}
      className="flex flex-col gap-6"
    >
      <FieldGroup variant="auth">
        <AuthHeading
          title="What's your business called?"
          description="We name your workspace and your agent after it."
        />
        {failureMessage ? (
          <FormAlert tone="error">{failureMessage}</FormAlert>
        ) : null}
        {signOut.error ? (
          <FormAlert tone="error">{signOut.error}</FormAlert>
        ) : null}
        <Field data-invalid={!!errors.name || undefined}>
          <FieldLabel htmlFor="onboarding-name">Business name</FieldLabel>
          <Input
            variant="form"
            id="onboarding-name"
            autoComplete="organization"
            maxLength={60}
            autoFocus
            placeholder="Acme Bakery"
            {...describedBy("onboarding-name", errors.name, { hint: true })}
            {...form.register("name")}
          />
          {errors.name ? (
            <FieldError id="onboarding-name-error" errors={[errors.name]} />
          ) : (
            <FieldDescription id="onboarding-name-hint">
              Up to 60 characters.
            </FieldDescription>
          )}
        </Field>
        <Field>
          <SubmitButton pending={pending}>Continue</SubmitButton>
          <FieldDescription className="text-center">
            Signed in as{" "}
            <span className="font-medium text-foreground">{email}</span>. Not
            you?{" "}
            <Button
              type="button"
              variant="link"
              size="inline"
              disabled={pending}
              aria-busy={signOut.pending || undefined}
              onClick={signOut.signOut}
            >
              Log out
            </Button>
          </FieldDescription>
        </Field>
      </FieldGroup>
    </form>
  );
}
