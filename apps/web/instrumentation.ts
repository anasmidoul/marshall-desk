// Runs once per server instance, before any request. Registers the in-process
// oRPC router client on globalThis (oRPC v2 "Optimize SSR") so that
// `@/lib/orpc/client` picks it up on the server without importing server-only
// code (next/headers, Prisma) into the client-component graph.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./lib/orpc/client.server");
  }
}
