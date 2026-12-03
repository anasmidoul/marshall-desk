"use client";

import { useEffect, useRef } from "react";

/**
 * Runs `reset` when the page is hidden or unmounted. With `cacheComponents`,
 * a page the owner navigates away from stays mounted inside a hidden
 * `<Activity>` and keeps its state; this clears what must not come back
 * (typed passwords, old errors and notices).
 */
export function useResetOnHide(reset: () => void) {
  const latest = useRef(reset);
  useEffect(() => {
    latest.current = reset;
  });
  useEffect(() => () => latest.current(), []);
}
