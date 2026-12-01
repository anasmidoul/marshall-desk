import type { Contract } from "@marshal-desk/contract";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ContractRouterClient } from "@orpc/contract";
import { createTanstackQueryUtils } from "@orpc/tanstack-query";

// oRPC v2 "Optimize SSR": on the server, instrumentation.ts registers a router
// client on globalThis (see client.server.ts) before the first request, so
// Server Components and SSR call procedures in-process. In the browser this
// falls back to RPCLink over /api/rpc. Nothing server-only is imported here.

export type ORPCClient = ContractRouterClient<Contract>;

declare global {
  var $client: ORPCClient | undefined;
}

const link = new RPCLink({
  url: "/api/rpc",
  origin: () => {
    if (typeof window === "undefined") {
      throw new Error(
        "Server-side oRPC client missing: instrumentation.ts registers it.",
      );
    }
    return window.location.origin;
  },
});

export const client: ORPCClient =
  globalThis.$client ?? createORPCClient<ORPCClient>(link);

export const orpc = createTanstackQueryUtils(client);
