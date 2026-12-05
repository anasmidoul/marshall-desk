"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import {
  createAutosaveQueue,
  type AutosaveQueue,
  type AutosaveQueueOptions,
  type AutosaveState,
} from "./autosave-queue";

export type { AutosaveStatus } from "./autosave-queue";

const INITIAL: AutosaveState = { status: "idle", unsaved: false };

/**
 * Autosave for a form whose fields save as a partial patch (see
 * `autosave-queue.ts` for the queue itself). Adds what the page needs around
 * it: React state, and nothing lost on the way out. Pending debounced edits
 * are sent when the tab is hidden and when the page unmounts (route change);
 * closing or reloading the tab with anything unsaved asks first.
 *
 * The callbacks are always the latest ones, so they may change every render.
 */
export function useAutosave<TPatch extends object, TResult>(
  options: Omit<AutosaveQueueOptions<TPatch, TResult>, "onChange" | "timers">,
) {
  const [autosave] = useState(() => {
    const listeners = new Set<() => void>();
    const callbacks = { current: options };
    const queue: AutosaveQueue<TPatch> = createAutosaveQueue<TPatch, TResult>({
      debounceMs: options.debounceMs,
      send: (patch) => callbacks.current.send(patch),
      onSend: (patch) => callbacks.current.onSend?.(patch),
      onSuccess: (result) => callbacks.current.onSuccess?.(result),
      onError: (error) => callbacks.current.onError?.(error),
      onChange: () => listeners.forEach((listener) => listener()),
    });
    const subscribe = (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    };
    const setCallbacks = (next: typeof options) => {
      callbacks.current = next;
    };
    return { queue, subscribe, setCallbacks };
  });
  const { queue } = autosave;

  // The latest callbacks, for requests that finish after a re-render.
  useEffect(() => {
    autosave.setCallbacks(options);
  });

  const state = useSyncExternalStore(
    autosave.subscribe,
    queue.getState,
    () => INITIAL,
  );

  useEffect(() => {
    function onVisibilityChange() {
      if (document.visibilityState === "hidden") queue.flush();
    }
    function onBeforeUnload(event: BeforeUnloadEvent) {
      queue.flush();
      if (queue.getState().unsaved) event.preventDefault();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
      // Leaving the page (or hidden by the router): send what's typed. The
      // request finishes on its own; its result still reaches the cache.
      queue.flush();
    };
  }, [queue]);

  return {
    status: state.status,
    unsaved: state.unsaved,
    queue: queue.queue,
    discard: queue.discard,
    retry: queue.retry,
    outstanding: queue.outstanding,
  };
}
