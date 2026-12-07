// The real dependencies: Neon Object Storage over S3, OpenAI embeddings
// through the AI SDK, the realtime Worker's HTTP publisher and the database.
import { createOpenAI } from "@ai-sdk/openai";
import {
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import {
  createWorkspaceDb,
  findKnowledgeSourceByObjectKey,
} from "@marshal-desk/db";
import {
  createHttpPublisher,
  disabledPublisher,
  EMBEDDING_MODEL,
  type RealtimePublisher,
} from "@marshal-desk/shared";
import { embedMany } from "ai";
import { z } from "zod";

import { KNOWLEDGE_BUCKET } from "./handler";
import {
  MAX_OBJECT_BYTES,
  ObjectTooLargeError,
  type IngestDeps,
} from "./ingest";

type Env = Record<string, string | undefined>;

/** A required variable is missing; the name shows in the invocation log. */
class MissingEnvError extends Error {
  constructor(variable: string) {
    super(`${variable} is not set.`);
    this.name = `MissingEnvError(${variable})`;
  }
}

const storageEnvSchema = z.object({
  AWS_ENDPOINT_URL_S3: z.url(),
  AWS_REGION: z.string().min(1),
  AWS_ACCESS_KEY_ID: z.string().min(1),
  AWS_SECRET_ACCESS_KEY: z.string().min(1),
});

function isNotFound(error: unknown): boolean {
  return (
    error instanceof S3ServiceException &&
    (error.name === "NotFound" ||
      error.name === "NoSuchKey" ||
      error.$metadata.httpStatusCode === 404)
  );
}

/** Reads the body, giving up as soon as it passes `limit` bytes. */
async function readCapped(
  body: AsyncIterable<Uint8Array>,
  limit: number,
): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let total = 0;
  for await (const part of body) {
    total += part.length;
    if (total > limit) throw new ObjectTooLargeError();
    parts.push(part);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

export function createS3Storage(env: Env): IngestDeps["storage"] {
  const config = storageEnvSchema.parse(env);
  const client = new S3Client({
    region: config.AWS_REGION,
    endpoint: config.AWS_ENDPOINT_URL_S3,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.AWS_ACCESS_KEY_ID,
      secretAccessKey: config.AWS_SECRET_ACCESS_KEY,
    },
    // Neon Object Storage needs these (see apps/web/server/storage.ts).
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    maxAttempts: 5,
    retryMode: "standard",
  });
  return {
    async get(key) {
      try {
        const result = await client.send(
          new GetObjectCommand({ Bucket: KNOWLEDGE_BUCKET, Key: key }),
        );
        if ((result.ContentLength ?? 0) > MAX_OBJECT_BYTES) {
          // Free the connection without reading the body.
          (result.Body as { destroy?: () => void } | undefined)?.destroy?.();
          throw new ObjectTooLargeError();
        }
        if (!result.Body) return new Uint8Array();
        return await readCapped(
          result.Body as unknown as AsyncIterable<Uint8Array>,
          MAX_OBJECT_BYTES,
        );
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
    async head(key) {
      try {
        await client.send(
          new HeadObjectCommand({ Bucket: KNOWLEDGE_BUCKET, Key: key }),
        );
        return true;
      } catch (error) {
        if (isNotFound(error)) return false;
        throw error;
      }
    },
  };
}

export function createOpenAIEmbedder(apiKey: string): IngestDeps["embed"] {
  const model = createOpenAI({ apiKey }).embedding(EMBEDDING_MODEL);
  return async (values) => {
    // embedMany splits the values into batches the provider accepts.
    const { embeddings } = await embedMany({
      model,
      values,
      maxParallelCalls: 2,
      maxRetries: 2,
    });
    return embeddings;
  };
}

function createPublisher(env: Env): RealtimePublisher {
  const url = env["REALTIME_PUBLISH_URL"];
  const secret = env["REALTIME_PUBLISH_SECRET"];
  if (!url || !secret) {
    console.warn(
      "[ingest] REALTIME_PUBLISH_URL or REALTIME_PUBLISH_SECRET is not set: status changes are not published.",
    );
    return disabledPublisher;
  }
  return createHttpPublisher({ url, secret });
}

/** Builds the real dependencies from the environment. Throws when a required variable is missing. */
export function createDeps(env: Env = process.env): IngestDeps {
  const apiKey = env["OPENAI_API_KEY"];
  if (!apiKey) throw new MissingEnvError("OPENAI_API_KEY");
  if (!env["DATABASE_URL"]) throw new MissingEnvError("DATABASE_URL");
  return {
    lookup: findKnowledgeSourceByObjectKey,
    openDb: createWorkspaceDb,
    storage: createS3Storage(env),
    embed: createOpenAIEmbedder(apiKey),
    publisher: createPublisher(env),
    now: () => new Date(),
  };
}
