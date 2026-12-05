"use client";

import { CheckIcon, CircleAlertIcon, Loader2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { AutosaveStatus } from "./use-autosave";

/** Hold "Saving…" back this long, so fast saves never show it. */
const SHOW_DELAY_MS = 400;
/** Once shown, keep "Saving…" at least this long, so it can be read. */
const MIN_VISIBLE_MS = 600;
/** "Saved" fades out after this long. */
const QUIET_AFTER_MS = 3000;

type Display = "none" | "saving" | "saved" | "quiet" | "error";

/**
 * What the indicator shows, smoothed so quick saves don't flicker: "Saving…"
 * appears only for a save slower than 400 ms and then stays for at least
 * 600 ms; "Saved" goes quiet after 3 s.
 */
function useDisplay(status: AutosaveStatus): Display {
  const [display, setDisplay] = useState<Display>("none");
  const shownAt = useRef<number | null>(null);

  useEffect(() => {
    if (status === "idle") return;
    if (status === "saving") {
      if (shownAt.current !== null) return;
      const timer = setTimeout(() => {
        shownAt.current = performance.now();
        setDisplay("saving");
      }, SHOW_DELAY_MS);
      return () => clearTimeout(timer);
    }
    const wait =
      shownAt.current === null
        ? 0
        : Math.max(0, shownAt.current + MIN_VISIBLE_MS - performance.now());
    const timer = setTimeout(() => {
      shownAt.current = null;
      setDisplay(status);
    }, wait);
    return () => clearTimeout(timer);
  }, [status]);

  useEffect(() => {
    if (display !== "saved") return;
    const timer = setTimeout(() => setDisplay("quiet"), QUIET_AFTER_MS);
    return () => clearTimeout(timer);
  }, [display]);

  return display;
}

/**
 * Autosave status beside the page title's actions: "Saving…", "Saved", or
 * "Couldn't save" with Retry. Each state fades in (opacity only, so it holds
 * under reduced motion); "Saved" then fades away. Announced politely.
 */
export function SaveStatus({
  status,
  onRetry,
  className,
}: {
  status: AutosaveStatus;
  onRetry: () => void;
  className?: string;
}) {
  const display = useDisplay(status);

  return (
    <div
      className={cn(
        "flex min-h-8 items-center gap-2 text-sm text-muted-foreground",
        className,
      )}
    >
      <p
        role="status"
        aria-live="polite"
        aria-atomic
        className="flex items-center"
      >
        {display === "saving" ? (
          <Label key="saving">
            <Loader2Icon
              aria-hidden
              className="size-4 animate-spin motion-reduce:animate-none"
            />
            Saving…
          </Label>
        ) : display === "saved" || display === "quiet" ? (
          <Label
            key="saved"
            className={cn(display === "quiet" && "opacity-0 duration-300")}
          >
            <CheckIcon aria-hidden className="size-4" />
            Saved
          </Label>
        ) : display === "error" ? (
          <Label key="error" className="text-destructive">
            <CircleAlertIcon aria-hidden className="size-4" />
            Couldn&apos;t save
          </Label>
        ) : null}
      </p>
      {display === "error" && status === "error" && (
        <Button variant="link" size="inline" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

function Label({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 transition-opacity duration-150 ease-out starting:opacity-0",
        className,
      )}
    >
      {children}
    </span>
  );
}
