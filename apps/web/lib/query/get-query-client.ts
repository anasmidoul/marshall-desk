import { createHydrationOptions } from "@orpc/tanstack-query";
import {
  QueryClient,
  defaultShouldDehydrateQuery,
  environmentManager,
} from "@tanstack/react-query";
import { cache } from "react";

function makeQueryClient() {
  const hydration = createHydrationOptions();
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Above 0 so data prefetched on the server isn't refetched on mount.
        staleTime: 60 * 1000,
      },
      dehydrate: {
        ...hydration.dehydrate,
        // Also stream pending queries started in Server Components.
        shouldDehydrateQuery: (query) =>
          defaultShouldDehydrateQuery(query) ||
          query.state.status === "pending",
      },
      hydrate: hydration.hydrate,
    },
  });
}

let browserQueryClient: QueryClient | undefined;

const getServerQueryClient = cache(makeQueryClient);

/** One QueryClient per request on the server, one per tab in the browser. */
export function getQueryClient(): QueryClient {
  if (environmentManager.isServer()) return getServerQueryClient();
  browserQueryClient ??= makeQueryClient();
  return browserQueryClient;
}
