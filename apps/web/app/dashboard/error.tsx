"use client";

import { useQueryErrorResetBoundary } from "@tanstack/react-query";
import { CircleAlertIcon } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

/**
 * Shown inside the dashboard shell (sidebar and header stay) when a page
 * fails, including a `useSuspenseQuery` that couldn't load its data.
 */
export default function DashboardError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  const queryErrors = useQueryErrorResetBoundary();

  useEffect(() => {
    console.error(error);
  }, [error]);

  function tryAgain() {
    // Let failed suspense queries fetch again, then re-render the page.
    queryErrors.reset();
    retry();
  }

  return (
    <div className="flex flex-1 flex-col p-4 lg:p-6">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CircleAlertIcon />
          </EmptyMedia>
          <EmptyTitle>This page didn&apos;t load</EmptyTitle>
          <EmptyDescription>
            Something went wrong on our side. Try again in a moment.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={tryAgain}>Try again</Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}
