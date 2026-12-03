import { Skeleton } from "@/components/ui/skeleton";

/** Placeholder while a form that reads the URL or session streams in. */
export function AuthFormSkeleton({ fields = 2 }: { fields?: number }) {
  return (
    <div aria-hidden className="flex flex-col gap-5">
      <div className="flex flex-col items-center gap-2">
        <Skeleton className="h-7 w-52" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      {Array.from({ length: fields }, (_, index) => (
        <div key={index} className="flex flex-col gap-2">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-10 w-full" />
        </div>
      ))}
      <Skeleton className="h-10 w-full" />
    </div>
  );
}
