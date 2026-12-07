import { useState } from "react";

/**
 * Which ids arrived while this component was on screen, so live arrivals
 * can animate (`data-arrived`) and what was there on load stays still.
 * Changing `scope` (another conversation, a new search) takes the ids
 * shown at that moment as the new baseline.
 */
export function useArrivals(ids: readonly string[], scope = "") {
  const [baseline, setBaseline] = useState(() => ({
    scope,
    ids: new Set(ids),
  }));
  if (baseline.scope !== scope) {
    setBaseline({ scope, ids: new Set(ids) });
    return () => false;
  }
  return (id: string) => !baseline.ids.has(id);
}

/**
 * Whether `value` differs from the one at mount: a status or list that
 * changed in front of the owner swaps with `data-swapped` (key the element
 * on the value so the swap replays each time).
 */
export function useChangedSinceMount(value: string) {
  const [initial] = useState(value);
  return value !== initial;
}
