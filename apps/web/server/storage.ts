// Object storage on Neon Object Storage (S3-compatible): agent avatars and
// knowledge sources, behind the AvatarStorage and KnowledgeStorage interfaces
// the procedures receive through the oRPC context. The storage variables are
// optional at build and load time: without them the upload procedures answer
// STORAGE_UNAVAILABLE and the rest of the app works.
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { z } from "zod";

import type { AvatarStorage, KnowledgeStorage } from "./context";

/** Public-read bucket for agent avatars (declared in neon.ts). */
export const AVATAR_BUCKET = "user-profile-images";
/** Private bucket for knowledge files and text sources (declared in neon.ts). */
export const KNOWLEDGE_BUCKET = "uploads";

/** Presigned upload URLs expire after five minutes. */
const PRESIGN_EXPIRES_SECONDS = 300;

export class StorageUnavailableError extends Error {
  constructor(message = "Object storage is not configured.") {
    super(message);
    this.name = "StorageUnavailableError";
  }
}

const endpointSchema = z.url().transform((url) => url.replace(/\/+$/, ""));

const storageEnvSchema = z.object({
  AWS_ENDPOINT_URL_S3: endpointSchema,
  AWS_REGION: z.string().min(1),
  AWS_ACCESS_KEY_ID: z.string().min(1),
  AWS_SECRET_ACCESS_KEY: z.string().min(1),
});

/** Path-style public URL; each key segment is percent-encoded. */
export function avatarPublicUrl(endpoint: string, key: string): string {
  const path = key.split("/").map(encodeURIComponent).join("/");
  return `${endpoint}/${AVATAR_BUCKET}/${path}`;
}

function isNotFound(error: unknown): boolean {
  return (
    error instanceof S3ServiceException &&
    (error.name === "NotFound" ||
      error.name === "NoSuchKey" ||
      error.$metadata.httpStatusCode === 404)
  );
}

function isRangeNotSatisfiable(error: unknown): boolean {
  return (
    error instanceof S3ServiceException &&
    (error.name === "InvalidRange" || error.$metadata.httpStatusCode === 416)
  );
}

/**
 * Lazily creates the S3 client from the environment, validated on first use
 * (not at module load).
 */
function lazyClient(source: Record<string, string | undefined>) {
  let client: S3Client | undefined;
  return function getClient(): S3Client {
    if (client) return client;
    const parsed = storageEnvSchema.safeParse(source);
    if (!parsed.success) {
      throw new StorageUnavailableError(
        `Object storage is not configured: ${parsed.error.issues
          .map((issue) => issue.path.join("."))
          .join(", ")}`,
      );
    }
    const env = parsed.data;
    client = new S3Client({
      region: env.AWS_REGION,
      endpoint: env.AWS_ENDPOINT_URL_S3,
      forcePathStyle: true,
      credentials: {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      },
      // Neon Object Storage needs these: default checksums break presigned PUTs.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      // Standard retries back off on 503 SlowDown.
      maxAttempts: 5,
      retryMode: "standard",
    });
    return client;
  };
}

/** The operations both buckets share. */
function bucketOperations(bucket: string, getClient: () => S3Client) {
  return {
    async presignPut({
      key,
      contentType,
      size,
    }: {
      key: string;
      contentType: string;
      size: number;
    }) {
      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType,
        ContentLength: size,
      });
      // Content-Length is signed too: the upload must be exactly `size` bytes.
      // Browsers set it from the body themselves (fetch ignores it as a header).
      const url = await getSignedUrl(getClient(), command, {
        expiresIn: PRESIGN_EXPIRES_SECONDS,
        signableHeaders: new Set(["content-type", "content-length"]),
      });
      return {
        url,
        headers: {
          "Content-Type": contentType,
          "Content-Length": String(size),
        },
      };
    },

    async head(key: string) {
      try {
        const result = await getClient().send(
          new HeadObjectCommand({ Bucket: bucket, Key: key }),
        );
        return {
          size: result.ContentLength ?? 0,
          contentType: result.ContentType ?? null,
        };
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },

    async readPrefix(key: string, bytes: number) {
      try {
        const result = await getClient().send(
          new GetObjectCommand({
            Bucket: bucket,
            Key: key,
            Range: `bytes=0-${bytes - 1}`,
          }),
        );
        const body = (await result.Body?.transformToByteArray()) ?? null;
        return body ? body.subarray(0, bytes) : new Uint8Array();
      } catch (error) {
        // An empty object has no byte 0.
        if (isRangeNotSatisfiable(error)) return new Uint8Array();
        throw error;
      }
    },

    async delete(key: string) {
      await getClient().send(
        new DeleteObjectCommand({ Bucket: bucket, Key: key }),
      );
    },
  };
}

/** The avatar bucket's S3 implementation. */
export function createS3AvatarStorage(
  source: Record<string, string | undefined> = process.env,
): AvatarStorage {
  return {
    ...bucketOperations(AVATAR_BUCKET, lazyClient(source)),
    publicUrl(key) {
      const endpoint = endpointSchema.safeParse(source["AWS_ENDPOINT_URL_S3"]);
      return endpoint.success ? avatarPublicUrl(endpoint.data, key) : null;
    },
  };
}

/** The knowledge bucket's S3 implementation. */
export function createS3KnowledgeStorage(
  source: Record<string, string | undefined> = process.env,
): KnowledgeStorage {
  const getClient = lazyClient(source);
  return {
    ...bucketOperations(KNOWLEDGE_BUCKET, getClient),
    async putText(key, text) {
      await getClient().send(
        new PutObjectCommand({
          Bucket: KNOWLEDGE_BUCKET,
          Key: key,
          Body: text,
          ContentType: "text/plain; charset=utf-8",
        }),
      );
    },
    async getText(key) {
      try {
        const result = await getClient().send(
          new GetObjectCommand({ Bucket: KNOWLEDGE_BUCKET, Key: key }),
        );
        return (await result.Body?.transformToString("utf-8")) ?? "";
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
  };
}

/** Runs a storage call, turning missing configuration into `unavailable()` (STORAGE_UNAVAILABLE). */
export async function withStorage<T>(
  call: () => Promise<T>,
  unavailable: () => Error,
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof StorageUnavailableError) throw unavailable();
    throw error;
  }
}

/** Deletes an object without failing the request; failures are logged. */
export async function deleteQuietly(
  storage: { delete(key: string): Promise<void> },
  key: string,
) {
  try {
    await storage.delete(key);
  } catch (error) {
    console.error(`Could not delete object ${key}`, error);
  }
}

/** The app's storage, shared by the route handlers and the server-side client. */
export const avatarStorage: AvatarStorage = createS3AvatarStorage();
export const knowledgeStorage: KnowledgeStorage = createS3KnowledgeStorage();
