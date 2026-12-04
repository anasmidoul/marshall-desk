import { Skeleton } from "@/components/ui/skeleton";

/**
 * Static stand-in for the dashboard shell while the session and sidebar
 * cookie are read. Mirrors the expanded inset sidebar (16 rem, hidden on
 * phones), the rounded content panel and the 56 px header.
 */
export function DashboardShellSkeleton() {
  return (
    <div className="flex min-h-svh w-full bg-sidebar" aria-busy="true">
      <div className="hidden w-64 shrink-0 flex-col gap-4 p-2 md:flex">
        <div className="flex h-11 items-center gap-2.5 px-1.5">
          <Skeleton className="size-8 rounded-full" />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="flex flex-col gap-2 px-2">
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
        </div>
        <Skeleton className="mt-auto h-14" />
      </div>
      <div className="flex flex-1 flex-col bg-background md:m-2 md:ml-0 md:rounded-xl md:shadow-sm">
        <div className="flex h-14 items-center gap-2 border-b px-4 lg:px-6">
          <Skeleton className="size-9" />
          <Skeleton className="h-4 w-16" />
        </div>
        <div className="flex flex-col gap-6 p-4 lg:p-6">
          <Skeleton className="h-8 w-48" />
        </div>
      </div>
    </div>
  );
}
