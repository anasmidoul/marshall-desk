/** The `{ error }` half of a Better Auth client result. */
export type AuthError = {
  code?: string | undefined;
  status?: number | undefined;
  message?: string | undefined;
};

export const NETWORK_ERROR =
  "We couldn't reach MarshallDesk. Check your connection and try again.";
export const GENERIC_ERROR = "Something went wrong. Try again in a moment.";
export const RATE_LIMITED = "Too many requests. Wait a minute, then try again.";

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Incorrect email or password.",
  INVALID_EMAIL: "Enter a valid email address.",
  INVALID_PASSWORD: "Incorrect email or password.",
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
export function isTransportFailure(error: AuthError) {
  const status = error.status ?? 0;
  return status === 0 || status === 429 || status >= 500;
}

/** A human-readable sentence for a Better Auth error. Never echoes server text. */
export function authErrorMessage(error: AuthError) {
  const status = error.status ?? 0;
  if (status === 429) return RATE_LIMITED;
  if (status === 0) return NETWORK_ERROR;
  if (error.code && error.code in MESSAGES) return MESSAGES[error.code];
  return GENERIC_ERROR;
}

/**
 * Reads a failure from the Neon Auth client. Non-OK responses are thrown as a
 * Supabase-style `AuthApiError` whose `.error` holds the raw Better Auth body
 * (`code`, and the HTTP `status`); a returned `{ error }` uses the Better Auth
 * shape directly. Anything else (offline, CORS) has no status.
 */
function toAuthError(failure: unknown): AuthError {
  if (typeof failure !== "object" || failure === null) return { status: 0 };
  const outer = failure as {
    status?: unknown;
    code?: unknown;
    error?: unknown;
  };
  const inner =
    typeof outer.error === "object" && outer.error !== null
      ? (outer.error as { status?: unknown; code?: unknown })
      : {};
  const status = [inner.status, outer.status].find(
    (value): value is number => typeof value === "number",
  );
  const code = [inner.code, outer.code].find(
    (value): value is string => typeof value === "string",
  );
  return { status: status ?? 0, code };
}

/**
 * Runs a Neon Auth client call and returns its failure, if any, as an
 * `AuthError`, whether the client returned it or threw it.
 */
export async function callAuth(
  call: () => Promise<{ error?: unknown } | unknown>,
): Promise<{ error: AuthError | null }> {
  try {
    const result = await call();
    const error =
      typeof result === "object" && result !== null && "error" in result
        ? result.error
        : null;
    return { error: error ? toAuthError(error) : null };
  } catch (failure) {
    return { error: toAuthError(failure) };
  }
}
