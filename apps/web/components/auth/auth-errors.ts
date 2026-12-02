import { isAuthError } from "@neon/auth/next";

import { GENERIC_ERROR, NETWORK_ERROR } from "@/lib/errors";

/** A failed Neon Auth call: the raw Better Auth `code` and HTTP `status` (0 when no response). */
export type AuthError = {
  code?: string | undefined;
  status: number;
};

const RATE_LIMITED = "Too many requests. Wait a minute, then try again.";

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Incorrect email or password.",
  // Same wording as above on purpose: don't reveal which of the two was wrong.
  INVALID_PASSWORD: "Incorrect email or password.",
  INVALID_EMAIL: "Enter a valid email address.",
  PASSWORD_TOO_SHORT: "Use at least 8 characters.",
  PASSWORD_TOO_LONG: "Use at most 128 characters.",
  INVALID_OTP: "That code isn't right. Check it and try again.",
  OTP_EXPIRED: "That code has expired. Request a new one.",
  TOO_MANY_ATTEMPTS: "Too many attempts. Request a new code.",
};

/** Error codes after which the visitor needs a fresh one-time code. */
export const OTP_ERRORS = new Set([
  "INVALID_OTP",
  "OTP_EXPIRED",
  "TOO_MANY_ATTEMPTS",
]);

/** True when the request never got a usable answer: offline, 5xx, or rate limited. */
export function isTransportFailure({ status }: AuthError) {
  return status === 0 || status === 429 || status >= 500;
}

/** A human-readable sentence for a Neon Auth error. Never echoes server text. */
export function authErrorMessage({ code, status }: AuthError) {
  if (status === 429) return RATE_LIMITED;
  if (status === 0) return NETWORK_ERROR;
  return (code && MESSAGES[code]) ?? GENERIC_ERROR;
}

/**
 * The Neon Auth client throws a Supabase-style `AuthError` for every non-OK
 * response. Its top-level `code` is a lossy Supabase code (both password-length
 * errors become "weak_password"), so read the raw Better Auth body it carries
 * as `.error` instead. Anything else thrown (offline, CORS) has no response.
 */
function toAuthError(failure: unknown): AuthError {
  if (!isAuthError(failure)) return { status: 0 };
  const raw = (failure as { error?: { code?: unknown; status?: unknown } })
    .error;
  return {
    code: typeof raw?.code === "string" ? raw.code : undefined,
    status:
      typeof raw?.status === "number" ? raw.status : (failure.status ?? 0),
  };
}

/** Runs a Neon Auth client call and returns its failure, if any. */
export async function callAuth(
  call: () => Promise<unknown>,
): Promise<{ error: AuthError | null }> {
  try {
    const result = (await call()) as { error?: unknown } | null | undefined;
    // The client throws rather than returning `{ error }`; fail closed if it ever does.
    if (result?.error) throw result.error;
    return { error: null };
  } catch (failure) {
    return { error: toAuthError(failure) };
  }
}
