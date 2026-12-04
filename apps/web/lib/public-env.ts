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

export const publicEnv = {
  /** The app's origin without a trailing slash, e.g. https://app.example.com. */
  appUrl: appUrl.data,
} as const;
