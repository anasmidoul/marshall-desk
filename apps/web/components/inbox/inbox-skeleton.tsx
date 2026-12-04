import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Shown while the session check runs and until the client knows the screen size. */
export function InboxSkeleton() {
  return (
    <div
      className="flex h-full min-h-0 gap-3"
      aria-busy="true"
      aria-label="Loading inbox"
    >
      <div className="flex w-full flex-col md:w-85 md:shrink-0">
        <Card variant="pane">
          <div className="flex h-16 shrink-0 flex-col justify-center gap-2 border-b px-4">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-4 w-36" />
          </div>
          <div className="flex flex-col gap-2 px-3 pt-3">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
          <div className="flex flex-col gap-1 p-2">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex items-center gap-3 p-3">
                <Skeleton className="size-10 rounded-full" />
                <div className="flex flex-1 flex-col gap-2">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-full" />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
      <div className="hidden flex-1 flex-col md:flex">
        <Card variant="pane">
          <div className="flex h-16 items-center gap-3 border-b px-4">
            <Skeleton className="size-10 rounded-full" />
            <Skeleton className="h-4 w-40" />
          </div>
        </Card>
      </div>
    </div>
  );
}
