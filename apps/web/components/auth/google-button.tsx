"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth/client";

import { authErrorMessage, callAuth } from "./auth-errors";
import { absoluteUrl } from "./schemas";

/**
 * "Continue with Google". Leaves the app for Google, then lands on
 * `/dashboard`, which routes onward, or on `/auth/sign-in?error=google`.
 */
export function GoogleButton({
  disabled,
  onError,
}: {
  disabled?: boolean;
  onError: (message: string | null) => void;
}) {
  const [pending, setPending] = useState(false);

  async function handleClick() {
    setPending(true);
    onError(null);
    const { error } = await callAuth(() =>
      authClient.signIn.social({
        provider: "google",
        callbackURL: absoluteUrl("/dashboard"),
        // Absolute: the callback leaves this app's domain. Sign-in shows the banner.
        errorCallbackURL: absoluteUrl("/auth/sign-in?error=google"),
      }),
    );
    // On success the browser is already navigating to Google; keep the spinner.
    if (error) {
      setPending(false);
      onError(authErrorMessage(error));
    }
  }

  return (
    <Button
      type="button"
      variant="outline-card"
      size="form"
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      onClick={handleClick}
    >
      {pending ? (
        <Spinner data-icon="inline-start" />
      ) : (
        <GoogleIcon data-icon="inline-start" />
      )}
      Continue with Google
    </Button>
  );
}

function GoogleIcon(props: React.ComponentProps<"svg">) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden {...props}>
      <path
        fill="#4285F4"
        d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.53 5.53 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.81z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.13 0-5.78-2.11-6.73-4.95H1.27v3.11A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28V6.61H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.39l4-3.11z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.61l4 3.11C6.22 6.88 8.87 4.77 12 4.77z"
      />
    </svg>
  );
}
