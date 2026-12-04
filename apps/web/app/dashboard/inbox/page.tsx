import { dehydrate, HydrationBoundary } from "@tanstack/react-query";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { Inbox } from "@/components/inbox/inbox";
import { InboxSkeleton } from "@/components/inbox/inbox-skeleton";
import { requireDashboardUser } from "@/lib/auth/routing";
import { orpc } from "@/lib/orpc/client";
import { getQueryClient } from "@/lib/query/get-query-client";
import { firstName } from "@/server/messages";

export const metadata: Metadata = { title: "Inbox · MarshallDesk" };

export default function InboxPage() {
  // Fills the area under the 56 px header; each pane scrolls on its own.
  // `contain-inline-size` keeps the panes' content from widening the shell.
  return (
    <div className="flex h-[calc(100svh-3.5rem)] md:h-[calc(100svh-4.5rem)] min-h-0 flex-col overflow-hidden bg-surface-tint contain-inline-size">
      <Suspense
        fallback={
          <div className="flex min-h-0 flex-1 flex-col p-2 md:p-4">
            <InboxSkeleton />
          </div>
        }
      >
        <PrefetchedInbox />
      </Suspense>
    </div>
  );
}

async function PrefetchedInbox() {
  // Request-time data: opt out of prerendering before TanStack reads Date.now().
  await connection();
  // The page segment renders even when the layout's gate redirects, so the
  // page checks the session itself before fetching anything.
  const user = await requireDashboardUser();
  // The workspace seeds the agent's generated avatar; settings name it and
  // carry its uploaded avatar.
  const queryClient = getQueryClient();
  await Promise.all([
    queryClient.prefetchQuery(orpc.dashboard.workspace.get.queryOptions()),
    queryClient.prefetchQuery(orpc.dashboard.settings.get.queryOptions()),
    queryClient.prefetchQuery(orpc.dashboard.conversations.list.queryOptions()),
  ]);

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <Inbox
        owner={{
          firstName: firstName(user.name),
          image: user.image,
          // The same seed as the account menu's generated avatar.
          avatarSeed: user.name || user.email,
        }}
      />
    </HydrationBoundary>
  );
}
