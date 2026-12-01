"use client";

import { useState } from "react";

import { authClient } from "@/lib/auth/client";

import { authErrorMessage, callAuth } from "./auth-errors";

/**
 * Signs the owner out, then loads sign-in as a fresh document so no page
 * kept alive by the client router (and nothing typed into it) survives.
 * On failure the owner stays where they are and `error` explains why.
 */
export function useSignOut() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    setPending(true);
    setError(null);
    const { error: failure } = await callAuth(() => authClient.signOut());
    if (failure) {
      setPending(false);
      setError(authErrorMessage(failure));
      return;
    }
    // A full load on purpose: router.push would keep the hidden pages alive.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/auth/sign-in");
  }

  return { signOut, pending, error };
}
