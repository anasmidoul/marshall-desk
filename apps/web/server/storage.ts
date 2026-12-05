// Agent avatar storage on Neon Object Storage (S3-compatible), behind the
// AvatarStorage interface the procedures receive through the oRPC context.
// The storage variables are optional at build and load time: without them the
// avatar procedures answer STORAGE_UNAVAILABLE and the rest of the app works.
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

import type { AvatarStorage } from "./context";

/** Public-read bucket for agent avatars (declared in neon.ts). */
export const AVATAR_BUCKET = "user-profile-images";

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
 * The S3 implementation. The client is created on first use from the
 * environment, validated then (not at module load).
 */
export function createS3AvatarStorage(
  source: Record<string, string | undefined> = process.env,
): AvatarStorage {
  let client: S3Client | undefined;

  function getClient(): S3Client {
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
  }

  return {
    async presignPut({ key, contentType, size }) {
      const command = new PutObjectCommand({
        Bucket: AVATAR_BUCKET,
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

    async head(key) {
      try {
        const result = await getClient().send(
          new HeadObjectCommand({ Bucket: AVATAR_BUCKET, Key: key }),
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

    async readPrefix(key, bytes) {
      try {
        const result = await getClient().send(
          new GetObjectCommand({
            Bucket: AVATAR_BUCKET,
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

    async delete(key) {
      await getClient().send(
        new DeleteObjectCommand({ Bucket: AVATAR_BUCKET, Key: key }),
      );
    },

    publicUrl(key) {
      const endpoint = endpointSchema.safeParse(source["AWS_ENDPOINT_URL_S3"]);
      return endpoint.success ? avatarPublicUrl(endpoint.data, key) : null;
    },
  };
}

/** The app's storage, shared by the route handlers and the server-side client. */
export const avatarStorage: AvatarStorage = createS3AvatarStorage();
