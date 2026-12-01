import { PrismaNeon } from "@prisma/adapter-neon";

import { PrismaClient } from "../generated/prisma/client";

/** Creates a Prisma client on Neon's WebSocket adapter (not PrismaNeonHttp: it cannot run transactions). */
export function createPrismaClient(connectionString: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaNeon({ connectionString }) });
}

/**
 * Dev hot reload re-evaluates this module, so in development only the instance
 * is also kept on `globalThis` (non-enumerable symbol key) to keep one pool per
 * process. This is not a security boundary: `Symbol.for` keys are global and
 * listable. In production the client lives only in this module's scope.
 */
const SINGLETON_KEY = Symbol.for("marshal-desk.db.runtime-client");
type GlobalWithClient = typeof globalThis & {
  [SINGLETON_KEY]?: PrismaClient;
};

let runtimeClient: PrismaClient | undefined = (globalThis as GlobalWithClient)[
  SINGLETON_KEY
];

/**
 * The application's runtime client: pooled `DATABASE_URL` (the least-privilege
 * app role), created on first use and kept as a process-wide singleton.
 *
 * Internal to this package. Callers outside `packages/db` get only the
 * workspace-scoped client or the narrow helpers in `owner.ts`.
 */
export function getRuntimeClient(): PrismaClient {
  if (runtimeClient) return runtimeClient;
  const url = process.env["DATABASE_URL"];
  if (!url) {
    throw new Error("DATABASE_URL is not set (pooled URL for the app role).");
  }
  runtimeClient = createPrismaClient(url);
  if (process.env["NODE_ENV"] === "production") return runtimeClient;
  Object.defineProperty(globalThis, SINGLETON_KEY, {
    value: runtimeClient,
    enumerable: false,
    configurable: true,
    writable: false,
  });
  return runtimeClient;
}
