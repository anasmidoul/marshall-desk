"use client";

import { useQuery } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { orpc } from "@/lib/orpc/client";

/**
 * A knowledge source as the agent sees it: every chunk (passage) in order.
 * Opened from the knowledge base in widget settings and from an agent
 * answer's sources in the inbox; there, `usedChunkIds` marks the passages
 * that answer was given.
 */
export function SourceViewerDialog({
  sourceId,
  title,
  usedChunkIds,
  onOpenChange,
}: {
  /** The source to show; null keeps the dialog closed. */
  sourceId: string | null;
  /** Shown while the source loads. */
  title?: string;
  usedChunkIds?: readonly string[];
  onOpenChange: (open: boolean) => void;
}) {
  const query = useQuery({
    ...orpc.dashboard.knowledge.chunks.queryOptions({
      input: { id: sourceId ?? "" },
    }),
    enabled: sourceId !== null,
    retry: 1,
  });
  const used = new Set(usedChunkIds);
  const data = query.data;
  const count = data?.chunks.length ?? 0;

  return (
    <Dialog open={sourceId !== null} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85svh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="pr-8 break-all">
            {data?.title ?? title ?? "Knowledge source"}
          </DialogTitle>
          <DialogDescription>
            {data
              ? data.status === "ready"
                ? `${count === 1 ? "1 passage" : `${count} passages`} your agent can answer from${used.size > 0 ? ". Passages used in this answer are marked." : "."}`
                : data.status === "processing"
                  ? "Still processing. The passages appear once it's Ready."
                  : "This source failed, so your agent can't answer from it."
              : "The passages your agent can answer from."}
          </DialogDescription>
        </DialogHeader>

        <div className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4">
          {query.isPending ? (
            <div className="flex flex-col gap-3" role="status">
              {[0, 1, 2].map((row) => (
                <Skeleton key={row} className="h-20 w-full rounded-lg" />
              ))}
              <span className="sr-only">Loading passages…</span>
            </div>
          ) : query.isError ? (
            <p className="py-2 text-muted-foreground">
              Couldn&apos;t load this source. It may have been deleted.{" "}
              <Button
                variant="link"
                size="inline"
                onClick={() => query.refetch()}
              >
                Try again
              </Button>
            </p>
          ) : !data || count === 0 ? null : (
            <ol
              aria-label="Passages"
              className="flex flex-col divide-y rounded-lg border"
            >
              {data.chunks.map((chunk) => {
                const isUsed = used.has(chunk.id);
                return (
                  <li
                    key={chunk.id}
                    data-used={isUsed || undefined}
                    className="flex flex-col gap-1.5 px-3 py-3 data-used:bg-primary-soft"
                  >
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      Part {chunk.ordinal + 1}
                      {isUsed && (
                        <Badge variant="accent-outline">
                          Used in this answer
                        </Badge>
                      )}
                    </span>
                    <p className="leading-relaxed whitespace-pre-wrap">
                      {chunk.text}
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
