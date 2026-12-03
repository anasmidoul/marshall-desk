"use client";

import { useEffect, useState } from "react";

/**
 * Seconds left before another code can be requested; `start()` begins a new
 * countdown. Counts from an end time, not by ticks, so it stays right after
 * the page is hidden and shown again.
 */
export function useResendCooldown(seconds: number, startActive = true) {
  const [endsAt, setEndsAt] = useState(() =>
    startActive ? Date.now() + seconds * 1000 : 0,
  );
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (endsAt <= Date.now()) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [endsAt]);

  const remaining = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return { remaining, start: () => setEndsAt(Date.now() + seconds * 1000) };
}
