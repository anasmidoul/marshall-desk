"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

/** A clock that ticks every `intervalMs`. Client-only: the inbox never renders on the server. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export type InboxLayout = "phone" | "tablet" | "desktop";

/** Below this inbox width: one column. */
const TWO_PANES_FROM = 700;
/** From this inbox width: three panes (with the sidebar open, a 1280 px screen stays below it). */
const THREE_PANES_FROM = 1100;

function layoutFor(width: number): InboxLayout {
  if (width >= THREE_PANES_FROM) return "desktop";
  if (width >= TWO_PANES_FROM) return "tablet";
  return "phone";
}

/**
 * Chooses the layout from the inbox's own width, not the viewport's, so the
 * sidebar being open or collapsed is accounted for. Phone: one column.
 * Tablet: list and thread, visitor details in a sheet. Desktop: three
 * resizable panes. `null` until measured (server and first client render),
 * so the inbox shows its skeleton there.
 */
export function useInboxLayout() {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [layout, setLayout] = useState<InboxLayout | null>(null);
  useEffect(() => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setLayout(layoutFor(entry.contentRect.width)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return [setElement, layout] as const;
}

/** True when the platform's shortcut modifier is ⌘ rather than Ctrl. */
export function useIsMac() {
  return useSyncExternalStore(
    () => () => {},
    () => /Mac|iPhone|iPad/.test(navigator.userAgent),
    () => false,
  );
}
