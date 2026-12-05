/** The narrow view of the signed-in user that procedures and pages use. */
export type SessionUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  /** The account's photo, when the sign-in provider gives one. */
  image?: string | null;
};

export type Session = { user: SessionUser };

/** Metadata of a stored object, as the storage reports it. */
export type StoredObject = { size: number; contentType: string | null };

/**
 * Agent avatar storage (the public `user-profile-images` bucket). The route
 * handlers pass the S3 implementation from `server/storage.ts`; tests pass an
 * in-memory fake. Methods that reach the bucket throw `StorageUnavailableError`
 * when storage isn't configured.
 */
export type AvatarStorage = {
  /** A presigned PUT URL and the headers the uploader must send with it. */
  presignPut(input: {
    key: string;
    contentType: string;
    size: number;
  }): Promise<{ url: string; headers: Record<string, string> }>;
  /** The object's size and type, or null when it doesn't exist. */
  head(key: string): Promise<StoredObject | null>;
  /** Up to the first `bytes` bytes of the object. */
  readPrefix(key: string, bytes: number): Promise<Uint8Array>;
  delete(key: string): Promise<void>;
  /** The object's public URL, or null when the storage endpoint isn't configured. */
  publicUrl(key: string): string | null;
};

/**
 * Initial context every caller supplies: the route handlers and the
 * server-side client pass the real Neon Auth reader (`getServerSession`) and
 * S3 storage, tests pass fakes. The middleware that turns it into a workspace
 * is the same in both cases.
 */
export type InitialContext = {
  getSession: (options?: { fresh?: boolean }) => Promise<Session | null>;
  storage: AvatarStorage;
  /** The HTTP request, when there is one (not for the in-process client). */
  request?: Request;
};
