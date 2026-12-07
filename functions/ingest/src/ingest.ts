// The ingestion core: one stored object in, one outcome out. The HTTP handler
// (handler.ts) maps the outcome to a response; everything with side effects
// comes in through `deps`, so tests run it against fakes and a real database.
import { createHash } from "node:crypto";

import {
  KNOWLEDGE_OBJECT_KEY,
  type IngestSource,
  type WorkspaceDb,
} from "@marshal-desk/db";
import {
  EMBEDDING_DIMENSIONS,
  workspaceRoom,
  type RealtimePublisher,
} from "@marshal-desk/shared";

import { chunkText } from "./chunk";
import { parseSource, REASONS, type SourceExtension } from "./parse";

/** The knowledge file limit (KNOWLEDGE_LIMITS.fileBytes in packages/contract). */
export const KNOWLEDGE_FILE_BYTES = 10 * 1024 * 1024;
/** Download cap: the file limit plus a margin; anything bigger fails. */
export const MAX_OBJECT_BYTES = KNOWLEDGE_FILE_BYTES + 64 * 1024;
/**
 * More chunks than this fails the source (about a million characters). The
 * chunks are written in one interactive transaction, which Prisma ends after
 * 5 seconds: 1,000 chunks took about 3 s from a laptop, 2,000 timed out.
 */
export const MAX_CHUNKS = 2000;

/**
 * Prisma's interactive transactions end after 5 s by default; inserting a
 * large source's chunks (measured: 1,000 in ~3 s from a laptop) needs more,
 * and a concurrent delivery may wait on the row lock first.
 */
const COMMIT_TRANSACTION = { timeout: 60_000, maxWait: 10_000 };

/**
 * Retry policy. `attempt` is 1 for the first delivery. A file is PUT before
 * its row exists (confirmFile) and a replacement gets its key before the row
 * is repointed, so a missing row is retried for about two minutes.
 */
export const RETRY = {
  rowMissing: { retryAfterSeconds: 15, maxAttempts: 9 },
  /**
   * Embedding errors and unexpected errors: the 3rd delivery that finds the
   * row is the last. `attempt` also counts the row-missing deliveries before
   * the row existed, so a delivery is final only when `attempt` has reached
   * `maxAttempts` AND the row has pointed at this key for `minRowAgeSeconds`:
   * long enough for two transient retries (2 × 60 s), less 20 s of slack for
   * early redelivery and clock skew between the app and the function.
   */
  transient: { retryAfterSeconds: 60, maxAttempts: 3, minRowAgeSeconds: 100 },
} as const;

/** Raised by storage when an object is larger than {@link MAX_OBJECT_BYTES}. */
export class ObjectTooLargeError extends Error {
  constructor() {
    super("Object is larger than the knowledge file limit.");
    this.name = "ObjectTooLargeError";
  }
}

/** The source row was deleted or now points at a newer object. */
class Superseded extends Error {
  constructor() {
    super("Knowledge source no longer points at this object.");
    this.name = "Superseded";
  }
}

/** Another delivery for this key already made the source Ready. */
class AlreadyReady extends Error {
  constructor() {
    super("Knowledge source is already Ready for this object.");
    this.name = "AlreadyReady";
  }
}

class EmbeddingError extends Error {
  constructor(cause: unknown) {
    super("Embedding failed.", { cause });
    this.name = "EmbeddingError";
  }
}

export type IngestDeps = {
  lookup: (objectKey: string) => Promise<IngestSource | null>;
  openDb: (workspaceId: string) => WorkspaceDb;
  storage: {
    /** The object's bytes, or null when it doesn't exist. May throw ObjectTooLargeError. */
    get(key: string): Promise<Uint8Array | null>;
    /** Whether the object exists, without downloading it. */
    head(key: string): Promise<boolean>;
  };
  embed: (values: string[]) => Promise<number[][]>;
  publisher: RealtimePublisher;
  now: () => Date;
};

export type Timings = Partial<
  Record<"download" | "parse" | "embed" | "commit", number>
>;

export type IngestResult =
  | { outcome: "ignored" }
  | { outcome: "object-gone"; sourceId?: string }
  | { outcome: "row-missing-retry"; retryAfterSeconds: number }
  | { outcome: "row-missing" }
  | { outcome: "skipped-unchanged"; sourceId: string }
  | { outcome: "superseded"; sourceId: string }
  | { outcome: "already-ready"; sourceId: string }
  | {
      outcome: "embed-retry";
      sourceId: string;
      retryAfterSeconds: number;
      error: string;
    }
  | { outcome: "ready"; sourceId: string; chunks: number }
  | { outcome: "failed"; sourceId: string; reason: string; error?: string };

export type IngestOutput = IngestResult & { timings: Timings };

/** Error name (and code, when there is one) for logs: never a message, which can carry content. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error";
  const code =
    "code" in error && typeof error.code === "string" ? `:${error.code}` : "";
  const status =
    "statusCode" in error && typeof error.statusCode === "number"
      ? `:${error.statusCode}`
      : "";
  const cause =
    error instanceof EmbeddingError ? `(${describeError(error.cause)})` : "";
  return `${error.name}${code}${status}${cause}`;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function timed<T>(
  timings: Timings,
  step: keyof Timings,
  fn: () => Promise<T>,
): Promise<T> {
  const started = performance.now();
  try {
    return await fn();
  } finally {
    timings[step] = Math.round(performance.now() - started);
  }
}

async function embedChunks(
  deps: IngestDeps,
  texts: string[],
): Promise<number[][]> {
  let vectors: number[][];
  try {
    vectors = await deps.embed(texts);
  } catch (error) {
    throw new EmbeddingError(error);
  }
  const valid =
    vectors.length === texts.length &&
    vectors.every(
      (vector) =>
        vector.length === EMBEDDING_DIMENSIONS &&
        vector.every((value) => Number.isFinite(value)),
    );
  if (!valid) throw new EmbeddingError(new Error("Unexpected embedding shape"));
  return vectors;
}

/**
 * Indexes the object at `objectKey`. The workspace comes only from the
 * knowledge source row that points at the key; every write is guarded by
 * `objectKey`, so a late or duplicate delivery for an older version of a
 * source never overwrites the newer one.
 *
 * Throws only for unexpected errors before the last attempt (the handler
 * answers 500 and the trigger retries).
 */
export async function ingestObject(
  input: { objectKey: string; attempt: number },
  deps: IngestDeps,
): Promise<IngestOutput> {
  const { objectKey: key, attempt } = input;
  const timings: Timings = {};
  const done = (result: IngestResult): IngestOutput => ({
    ...result,
    timings,
  });

  const keyMatch = KNOWLEDGE_OBJECT_KEY.exec(key);
  if (!keyMatch) return done({ outcome: "ignored" });
  const extension = keyMatch[2] as SourceExtension;

  const row = await deps.lookup(key);
  if (!row) {
    // Replaced or deleted: nothing will ever point at it.
    if (!(await deps.storage.head(key))) {
      return done({ outcome: "object-gone" });
    }
    if (attempt < RETRY.rowMissing.maxAttempts) {
      return done({
        outcome: "row-missing-retry",
        retryAfterSeconds: RETRY.rowMissing.retryAfterSeconds,
      });
    }
    return done({ outcome: "row-missing" });
  }

  const db = deps.openDb(row.workspaceId);
  // See RETRY.transient: row-missing deliveries don't use up the budget.
  const rowAgeSeconds = (deps.now().getTime() - row.updatedAt.getTime()) / 1000;
  const finalAttempt =
    attempt >= RETRY.transient.maxAttempts &&
    rowAgeSeconds >= RETRY.transient.minRowAgeSeconds;

  const publish = async (
    status: "ready" | "failed",
    failureReason: string | null,
    updatedAt: Date,
  ) => {
    await deps.publisher
      .publish("workspace", workspaceRoom(row.workspaceId), {
        type: "knowledge.source",
        sourceId: row.id,
        status,
        failureReason,
        updatedAt: updatedAt.toISOString(),
      })
      .catch(() => {});
  };

  /**
   * Failed + reason, only while the row still points at this key; drops its
   * chunks. A transient failure (the last attempt giving up) also leaves a
   * source alone that another delivery for this key already made Ready.
   */
  const fail = async (
    reason: string,
    options: { error?: unknown; transient?: boolean } = {},
  ) => {
    const { error, transient = false } = options;
    try {
      const updatedAt = await recordFailed(db, row, reason, transient);
      await publish("failed", reason, updatedAt);
      return done({
        outcome: "failed",
        sourceId: row.id,
        reason,
        ...(error === undefined ? {} : { error: describeError(error) }),
      });
    } catch (caught) {
      if (caught instanceof Superseded) {
        return done({ outcome: "superseded", sourceId: row.id });
      }
      if (caught instanceof AlreadyReady) {
        return done({ outcome: "already-ready", sourceId: row.id });
      }
      throw caught;
    }
  };

  try {
    let bytes: Uint8Array | null;
    try {
      bytes = await timed(timings, "download", () => deps.storage.get(key));
    } catch (error) {
      if (error instanceof ObjectTooLargeError) {
        return await fail(REASONS.tooLarge);
      }
      throw error;
    }
    if (bytes === null) {
      return done({ outcome: "object-gone", sourceId: row.id });
    }
    if (bytes.length > MAX_OBJECT_BYTES) return await fail(REASONS.tooLarge);

    const hash = sha256Hex(bytes);
    if (hash === row.contentHash && row.status === "ready") {
      return done({ outcome: "skipped-unchanged", sourceId: row.id });
    }

    const parsed = await timed(timings, "parse", () =>
      parseSource(bytes, extension),
    );
    if (!parsed.ok) {
      // A timeout depends on the instance, not the bytes: another delivery
      // may have indexed this key meanwhile, so it must not undo a Ready row.
      return await fail(parsed.reason, {
        transient: parsed.reason === REASONS.timedOut,
      });
    }
    const texts = chunkText(parsed.pages);
    if (texts.length === 0) {
      return await fail(extension === "pdf" ? REASONS.noText : REASONS.empty);
    }
    if (texts.length > MAX_CHUNKS) return await fail(REASONS.tooManyChunks);

    let vectors: number[][];
    try {
      vectors = await timed(timings, "embed", () => embedChunks(deps, texts));
    } catch (error) {
      if (!finalAttempt) {
        return done({
          outcome: "embed-retry",
          sourceId: row.id,
          retryAfterSeconds: RETRY.transient.retryAfterSeconds,
          error: describeError(error),
        });
      }
      return await fail(REASONS.unavailable, { error, transient: true });
    }

    const chunks = texts.map((text, ordinal) => ({
      ordinal,
      text,
      embedding: vectors[ordinal] ?? [],
    }));
    let updatedAt: Date;
    try {
      updatedAt = await timed(timings, "commit", () =>
        db.transaction(async (tx) => {
          // First statement: row-locks the source, so concurrent deliveries
          // for the same key run one after the other.
          const moved = await tx.knowledgeSource.updateManyAndReturn({
            where: { id: row.id, objectKey: key },
            data: { status: "ready", contentHash: hash, failureReason: null },
            select: { updatedAt: true },
          });
          const [source] = moved;
          if (!source) throw new Superseded();
          await tx.chunks.replaceForSource({ sourceId: row.id, chunks });
          return source.updatedAt;
        }, COMMIT_TRANSACTION),
      );
    } catch (error) {
      if (error instanceof Superseded) {
        return done({ outcome: "superseded", sourceId: row.id });
      }
      throw error;
    }
    await publish("ready", null, updatedAt);
    return done({ outcome: "ready", sourceId: row.id, chunks: chunks.length });
  } catch (error) {
    // Unexpected (database, storage): the trigger retries; the last attempt
    // records Failed so the source doesn't stay Processing forever.
    if (!finalAttempt) throw error;
    return await fail(REASONS.unavailable, { error, transient: true });
  }
}

/**
 * Marks the source Failed while it still points at this key. `transient`
 * (embedding or unexpected error) also requires that it isn't Ready: a
 * concurrent or earlier delivery may have indexed this very object, and a
 * late give-up must not undo that. A deterministic failure (the content
 * itself) keeps the plain key guard.
 */
async function recordFailed(
  db: WorkspaceDb,
  row: IngestSource,
  reason: string,
  transient: boolean,
): Promise<Date> {
  return db.transaction(async (tx) => {
    const moved = await tx.knowledgeSource.updateManyAndReturn({
      where: {
        id: row.id,
        objectKey: row.objectKey,
        ...(transient ? { status: { not: "ready" as const } } : {}),
      },
      data: { status: "failed", failureReason: reason.slice(0, 500) },
      select: { updatedAt: true },
    });
    const [source] = moved;
    if (!source) {
      if (transient) {
        const ready = await tx.knowledgeSource.count({
          where: { id: row.id, objectKey: row.objectKey, status: "ready" },
        });
        if (ready > 0) throw new AlreadyReady();
      }
      throw new Superseded();
    }
    // Search doesn't filter by status: a Failed source must not keep the
    // chunks of an earlier version.
    await tx.chunks.deleteForSource(row.id);
    return source.updatedAt;
  });
}
