import { Skeleton } from "@/components/ui/skeleton";

/**
 * Static stand-in for the dashboard shell while the session and sidebar
 * cookie are read. Mirrors the expanded sidebar (16 rem, hidden on phones)
 * and the 48 px header.
 */
export function DashboardShellSkeleton() {
  return (
    <div className="flex min-h-svh w-full" aria-busy="true">
      <div className="hidden w-64 shrink-0 flex-col gap-4 border-r bg-sidebar p-2 md:flex">
        <div className="flex h-8 items-center gap-2 px-1">
          <Skeleton className="size-6 rounded-full" />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="flex flex-col gap-1">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
        <Skeleton className="mt-auto h-12" />
      </div>
      <div className="flex flex-1 flex-col">
        <div className="flex h-12 items-center gap-2 border-b px-4 lg:px-6">
          <Skeleton className="size-7" />
          <Skeleton className="h-4 w-16" />
        </div>
        <div className="flex flex-col gap-6 p-4 lg:p-6">
          <Skeleton className="h-8 w-48" />
        </div>
      </div>
    </div>
  );
}
