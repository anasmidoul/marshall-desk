import type { RealtimePublisher } from "@marshal-desk/shared";

import type { AgentRunner } from "./agent/pipeline";
import type { QuestionGenerator } from "./suggested-questions";

export type { RealtimeParty, RealtimePublisher } from "@marshal-desk/shared";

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
 * Knowledge source storage (the private `uploads` bucket). Same conventions as
 * `AvatarStorage`: route handlers pass the S3 implementation, tests a fake,
 * and bucket calls throw `StorageUnavailableError` when unconfigured.
 */
export type KnowledgeStorage = {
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
  /** Stores a text source's text as a UTF-8 `.txt` object. */
  putText(key: string, text: string): Promise<void>;
  /** A stored text object, or null when it doesn't exist. */
  getText(key: string): Promise<string | null>;
  delete(key: string): Promise<void>;
};

/**
 * Initial context every caller supplies: the route handlers and the
 * server-side client pass the real Neon Auth reader (`getServerSession`), S3
 * storage, the realtime publisher and `after()`; tests pass fakes. The middleware that turns it into a workspace
 * is the same in both cases.
 */
export type InitialContext = {
  getSession: (options?: { fresh?: boolean }) => Promise<Session | null>;
  storage: AvatarStorage;
  knowledgeStorage: KnowledgeStorage;
  /** Realtime publishing; used only through `publishAfterCommit`. */
  publisher: RealtimePublisher;
  /**
   * Runs a task after the response without blocking it: Next.js `after()`
   * in the app (it throws outside a request scope), inline in tests.
   */
  defer: (task: () => Promise<void>) => void;
  /**
   * The agent pipeline, run after `widget.sendMessage` commits a visitor
   * message to a conversation in Agent: OpenAI in the route handlers, fake
   * models in tests. Without it no agent reply is attempted.
   */
  agent?: AgentRunner;
  /**
   * Writes the suggested questions from the knowledge base: OpenAI in the
   * route handlers, a fake in tests. Without it the stored questions are
   * never regenerated.
   */
  suggestQuestions?: QuestionGenerator;
  /** The HTTP request, when there is one (not for the in-process client). */
  request?: Request;
};
