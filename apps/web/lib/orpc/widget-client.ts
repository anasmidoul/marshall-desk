import { createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { createTanstackQueryUtils } from "@orpc/tanstack-query";

import type { ORPCClient } from "./client";

// The embed iframe's own oRPC client. It authenticates as the visitor with
// the JWT from `widget.session` (Authorization: Bearer), kept only in memory,
// and never shares the dashboard client (which would carry the owner's
// cookie-based session on the same origin). Browser only: on the server the
// embed page prefetches `widget.config` with the in-process client, and the
// query keys match because both utilities are built from the same contract.

type VisitorToken = { token: string; expiresAt: string };

let visitorToken: VisitorToken | null = null;
let refreshToken: (() => Promise<void>) | null = null;

/** Stores the visitor JWT used by every following call. */
export function setVisitorToken(token: VisitorToken | null) {
  visitorToken = token;
}

/**
 * Registers how to get a fresh token (call `widget.session` again). A call
 * refused with VISITOR_UNAUTHORIZED refreshes once through it and retries.
 */
export function setVisitorTokenRefresher(
  refresh: (() => Promise<void>) | null,
) {
  refreshToken = refresh;
}

const link = new RPCLink({
  url: "/api/rpc",
  origin: () => {
    if (typeof window === "undefined") {
      throw new Error("The widget client runs only in the embed iframe.");
    }
    return window.location.origin;
  },
  headers: (): Record<string, string> =>
    visitorToken ? { authorization: `Bearer ${visitorToken.token}` } : {},
  // Same origin as the dashboard: without this, fetch would attach the
  // owner's session cookie to visitor calls.
  fetch: (url, init) => globalThis.fetch(url, { ...init, credentials: "omit" }),
  interceptors: [
    async ({ next, path }) => {
      try {
        return await next();
      } catch (error) {
        const refresh = refreshToken;
        if (
          refresh &&
          path.join(".") !== "widget.session" &&
          error instanceof ORPCError &&
          error.code === "VISITOR_UNAUTHORIZED"
        ) {
          await refresh();
          return await next();
        }
        throw error;
      }
    },
  ],
});

export const widgetClient: ORPCClient = createORPCClient<ORPCClient>(link);

export const widgetOrpc = createTanstackQueryUtils(widgetClient);
