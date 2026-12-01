import { dehydrate, HydrationBoundary } from "@tanstack/react-query";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { WorkspaceHome } from "@/components/dashboard/workspace-home";
import { Skeleton } from "@/components/ui/skeleton";
import { orpc } from "@/lib/orpc/client";
import { requireDashboardUser } from "@/lib/auth/routing";
import { getQueryClient } from "@/lib/query/get-query-client";

export const metadata: Metadata = { title: "Home · MarshallDesk" };

export default function DashboardHomePage() {
  return (
    <div className="flex flex-1 flex-col gap-6 p-4 lg:p-6">
      <Suspense fallback={<Skeleton className="h-8 w-48" />}>
        <PrefetchedWorkspaceHome />
      </Suspense>
    </div>
  );
}

async function PrefetchedWorkspaceHome() {
  // Request-time data: opt out of prerendering before TanStack reads Date.now().
  await connection();
  // The page segment renders even when the layout's gate redirects, so the
  // page checks the session itself before fetching anything.
  await requireDashboardUser();
  const queryClient = getQueryClient();
  await queryClient.prefetchQuery(orpc.dashboard.workspace.get.queryOptions());

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <WorkspaceHome />
    </HydrationBoundary>
  );
}
