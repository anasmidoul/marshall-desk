// HTTP side of the function: validates a Neon Function Trigger delivery,
// runs ingestObject and maps its outcome to a status code. Only 2xx counts as
// success for the trigger; a 503 with Retry-After schedules the retry
// (unexpected errors included).
import { z } from "zod";

import {
  describeError,
  ingestObject,
  RETRY,
  type IngestDeps,
  type IngestOutput,
} from "./ingest";

export const KNOWLEDGE_BUCKET = "uploads";
export const KNOWLEDGE_PREFIX = "knowledge/";

/** The trigger's request body. Unknown fields are allowed and ignored. */
export const triggerEnvelopeSchema = z.object({
  version: z.unknown().optional(),
  invocation_id: z.string().optional(),
  trigger: z
    .object({ type: z.string(), id: z.unknown(), name: z.unknown() })
    .partial()
    .optional(),
  data: z.object({
    bucket_name: z.string().min(1),
    object_key: z.string().min(1),
  }),
  previous_attempts: z.array(z.unknown()).default([]),
  previous_attempts_omitted: z
    .union([z.number().int().nonnegative(), z.boolean()])
    .optional(),
});
export type TriggerEnvelope = z.infer<typeof triggerEnvelopeSchema>;

/** 1 for the first delivery; omitted earlier attempts count too. */
export function attemptNumber(envelope: TriggerEnvelope): number {
  const omitted = envelope.previous_attempts_omitted;
  const extra =
    typeof omitted === "number" ? omitted : omitted === true ? 100 : 0;
  return envelope.previous_attempts.length + extra + 1;
}

const json = (
  body: unknown,
  status: number,
  headers?: Record<string, string>,
) => Response.json(body, { status, ...(headers ? { headers } : {}) });

function toResponse(result: IngestOutput): Response {
  switch (result.outcome) {
    case "row-missing-retry":
    case "embed-retry":
      return json({ outcome: result.outcome }, 503, {
        "Retry-After": String(result.retryAfterSeconds),
      });
    default:
      return json({ outcome: result.outcome }, 200);
  }
}

export type Logger = (line: string) => void;

/**
 * The function's fetch handler. `getDeps` is called on the first delivery
 * that needs them, so the module loads without any environment.
 */
export function createHandler(
  getDeps: () => IngestDeps,
  log: Logger = (line) => console.log(line),
) {
  return async function handle(request: Request): Promise<Response> {
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "POST" },
      });
    }
    // Neon sets it and strips client-sent X-Neon-* headers: a request without
    // it didn't come from the trigger. (The URL is public; the work itself is
    // safe to repeat and trusts only the knowledge source row.)
    const invocationId = request.headers.get("x-neon-trigger-invocation-id");
    if (!invocationId) return new Response("Forbidden", { status: 403 });

    let envelope: TriggerEnvelope;
    try {
      const parsed = triggerEnvelopeSchema.safeParse(await request.json());
      if (!parsed.success) throw parsed.error;
      envelope = parsed.data;
    } catch {
      return json({ error: "Invalid trigger payload" }, 400);
    }

    const { bucket_name: bucket, object_key: objectKey } = envelope.data;
    const attempt = attemptNumber(envelope);
    const started = performance.now();
    const line = (fields: Record<string, unknown>) =>
      log(
        JSON.stringify({
          fn: "ingest",
          invocationId,
          attempt,
          ...fields,
          ms: Math.round(performance.now() - started),
        }),
      );

    if (
      bucket !== KNOWLEDGE_BUCKET ||
      !objectKey.startsWith(KNOWLEDGE_PREFIX)
    ) {
      line({ outcome: "ignored" });
      return json({ outcome: "ignored" }, 200);
    }

    try {
      const result = await ingestObject({ objectKey, attempt }, getDeps());
      const { timings, outcome, ...rest } = result;
      line({
        outcome,
        sourceId: "sourceId" in rest ? rest.sourceId : undefined,
        chunks: "chunks" in rest ? rest.chunks : undefined,
        reason: "reason" in rest ? rest.reason : undefined,
        error: "error" in rest ? rest.error : undefined,
        timings,
        ...(outcome === "row-missing"
          ? { note: "key belongs to nothing" }
          : {}),
      });
      return toResponse(result);
    } catch (error) {
      line({ outcome: "error", error: describeError(error) });
      // 503 + Retry-After rather than 500: the retry then comes after the
      // same delay as an embedding retry, which the final-attempt rule
      // (RETRY.transient.minRowAgeSeconds) is sized for.
      return json({ outcome: "error" }, 503, {
        "Retry-After": String(RETRY.transient.retryAfterSeconds),
      });
    }
  };
}
