// The app's realtime publisher (ADR 0007). The HTTP publisher itself lives in
// @marshal-desk/shared so the ingestion function sends events the same way.
import {
  createHttpPublisher,
  disabledPublisher,
  type RealtimePublisher,
} from "@marshal-desk/shared";
import { z } from "zod";

export { createHttpPublisher, disabledPublisher };
export type { HttpPublisherOptions } from "@marshal-desk/shared";

const envSchema = z.object({
  REALTIME_PUBLISH_URL: z.url({ protocol: /^https?$/ }),
  REALTIME_PUBLISH_SECRET: z.string().min(32),
});

let fromEnv: { key: string; publisher: RealtimePublisher } | undefined;

/**
 * The app's publisher, built from the environment on first use (not at
 * module load, so `next build` works without it). Missing or invalid
 * settings disable publishing with one warning.
 */
export const envPublisher: RealtimePublisher = {
  publish(party, room, event) {
    const url = process.env["REALTIME_PUBLISH_URL"];
    const secret = process.env["REALTIME_PUBLISH_SECRET"];
    const key = `${url ?? ""}\u0000${secret ?? ""}`;
    if (fromEnv?.key !== key) {
      const parsed = envSchema.safeParse({
        REALTIME_PUBLISH_URL: url,
        REALTIME_PUBLISH_SECRET: secret,
      });
      if (parsed.success) {
        fromEnv = {
          key,
          publisher: createHttpPublisher({
            url: parsed.data.REALTIME_PUBLISH_URL,
            secret: parsed.data.REALTIME_PUBLISH_SECRET,
          }),
        };
      } else {
        const names = [
          ...new Set(parsed.error.issues.map((issue) => issue.path.join("."))),
        ].join(", ");
        console.warn(
          `[realtime] publishing disabled: ${names} missing or invalid (REALTIME_PUBLISH_SECRET needs 32+ characters).`,
        );
        fromEnv = { key, publisher: disabledPublisher };
      }
    }
    return fromEnv.publisher.publish(party, room, event);
  },
};
