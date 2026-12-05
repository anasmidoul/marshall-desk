import { dehydrate, HydrationBoundary } from "@tanstack/react-query";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { WidgetSettings } from "@/components/widget-settings/widget-settings";
import { orpc } from "@/lib/orpc/client";
import { requireDashboardUser } from "@/lib/auth/routing";
import { getQueryClient } from "@/lib/query/get-query-client";

export const metadata: Metadata = { title: "Widget settings · MarshallDesk" };

export default function WidgetSettingsPage() {
  return (
    <div className="flex flex-1 flex-col gap-6 bg-surface-tint p-4 lg:p-6">
      <Suspense fallback={<WidgetSettingsSkeleton />}>
        <PrefetchedWidgetSettings />
      </Suspense>
    </div>
  );
}

async function PrefetchedWidgetSettings() {
  // Request-time data: opt out of prerendering before TanStack reads Date.now().
  await connection();
  // The page segment renders even when the layout's gate redirects, so the
  // page checks the session itself before fetching anything.
  await requireDashboardUser();
  const queryClient = getQueryClient();
  await Promise.all([
    queryClient.prefetchQuery(orpc.dashboard.workspace.get.queryOptions()),
    queryClient.prefetchQuery(orpc.dashboard.settings.get.queryOptions()),
    queryClient.prefetchQuery(orpc.dashboard.knowledge.list.queryOptions()),
  ]);

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <WidgetSettings />
    </HydrationBoundary>
  );
}

function WidgetSettingsSkeleton() {
  return (
    <div className="@container/settings mx-auto flex w-full max-w-440 flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="h-28 rounded-xl" />
      <div className="grid gap-6 @4xl/settings:grid-cols-[minmax(0,1fr)_25rem]">
        <Skeleton className="h-96 rounded-xl" />
        <Skeleton className="hidden h-150 rounded-xl @4xl/settings:block" />
      </div>
    </div>
  );
}
