"use client";

import { useSuspenseQuery } from "@tanstack/react-query";
import { MessageCircleIcon } from "lucide-react";

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { orpc } from "@/lib/orpc/client";

/** Reads with `useSuspenseQuery`: a failed load throws to `app/dashboard/error.tsx`. */
export function WorkspaceHome() {
  const { data: workspace } = useSuspenseQuery(
    orpc.dashboard.workspace.get.queryOptions(),
  );

  return (
    <>
      <h2 className="truncate text-2xl font-semibold tracking-tight">
        {workspace.name}
      </h2>
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MessageCircleIcon />
          </EmptyMedia>
          <EmptyTitle>Your workspace is ready</EmptyTitle>
          <EmptyDescription>
            Next come your chat widget and the knowledge base your agent answers
            from. They&apos;ll appear here as they become available.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </>
  );
}
