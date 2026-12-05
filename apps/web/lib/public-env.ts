import { z } from "zod";

// Public environment, inlined into the browser bundle at build time. Next.js
// replaces only literal `process.env.NEXT_PUBLIC_*` reads, so each variable is
// read by name here, never through `process.env[name]` or destructuring.

const appUrlSchema = z
  .string({ message: "NEXT_PUBLIC_APP_URL is not set." })
  .trim()
  .transform((value) => value.replace(/\/+$/, ""))
  .pipe(
    z.url({
      protocol: /^https?$/,
      message:
        "NEXT_PUBLIC_APP_URL must be an absolute http(s) URL, such as https://app.example.com.",
    }),
  );

const appUrl = appUrlSchema.safeParse(process.env.NEXT_PUBLIC_APP_URL);
if (!appUrl.success) {
  throw new Error(
    `Invalid public environment:\n${z.prettifyError(appUrl.error)}`,
  );
}

/** host[:port] only: partysocket adds the scheme (ws for localhost, wss otherwise). */
const realtimeHostSchema = z
  .string({ message: "NEXT_PUBLIC_REALTIME_HOST is not set." })
  .trim()
  .regex(/^[a-z0-9.-]+(:\d{1,5})?$/i, {
    message:
      "NEXT_PUBLIC_REALTIME_HOST must be host[:port] without a scheme, such as realtime.example.com or localhost:8787.",
  });

// Undefined until first read; null when unset or invalid.
let realtimeHost: string | null | undefined;

export const publicEnv = {
  /** The app's origin without a trailing slash, e.g. https://app.example.com. */
  appUrl: appUrl.data,
  /**
   * The realtime Worker's host, or null when NEXT_PUBLIC_REALTIME_HOST is
   * unset or invalid (realtime is then off, with one console warning). Read
   * on first use, so pages without realtime don't need it.
   */
  get realtimeHost(): string | null {
    if (realtimeHost !== undefined) return realtimeHost;
    const parsed = realtimeHostSchema.safeParse(
      process.env.NEXT_PUBLIC_REALTIME_HOST,
    );
    if (parsed.success) {
      realtimeHost = parsed.data;
    } else {
      realtimeHost = null;
      console.warn(
        `Realtime is off: ${z.prettifyError(parsed.error).replace(/\n/g, " ")}`,
      );
    }
    return realtimeHost;
  },
};
