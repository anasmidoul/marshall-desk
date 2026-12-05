/**
 * The core of autosave, free of React: debounces edits, coalesces them into
 * one patch, and sends patches one at a time, latest value winning.
 *
 * Edits move through three slots, oldest last:
 *
 *   buffer   – edits not handed over yet (a debounced text field is typing)
 *   pending  – edits waiting for the request in flight to finish
 *   inFlight – the patch being sent
 *
 * `queue()` merges into the buffer; `flush()` moves the buffer to pending and
 * starts a request if none is in flight. When a request finishes, whatever
 * piled up in pending goes next, merged into one patch. A failed patch moves
 * back into pending (newer edits override its fields) and waits for `retry()`
 * or the next flush.
 *
 * Status: idle (nothing sent yet) → saving (a request in flight) → saved
 * (everything handed over has been saved) or error (the last request failed).
 */

export type AutosaveStatus = "idle" | "saving" | "saved" | "error";

export type AutosaveQueueOptions<TPatch extends object, TResult> = {
  /** Sends one patch; at most one call runs at a time. */
  send: (patch: TPatch) => Promise<TResult>;
  /** Called just before a patch is sent, with exactly what is sent. */
  onSend?: (patch: TPatch) => void;
  /** Called with each successful response. */
  onSuccess?: (result: TResult) => void;
  /** Called with each failure. */
  onError?: (error: unknown) => void;
  /** Called whenever `getState()` would return something new. */
  onChange?: () => void;
  /** How long a debounced edit waits for the next one. */
  debounceMs?: number;
  /** Timer functions; replaced in tests. */
  timers?: {
    setTimeout: (fn: () => void, ms: number) => unknown;
    clearTimeout: (handle: unknown) => void;
  };
};

export type AutosaveState = {
  status: AutosaveStatus;
  /** Something is buffered, pending or in flight. */
  unsaved: boolean;
};

export type AutosaveQueue<TPatch extends object> = {
  /** Adds an edit. `immediate` sends it (and everything buffered) now. */
  queue: (patch: TPatch, options?: { immediate?: boolean }) => void;
  /** Drops a field's buffered edit (it became invalid before it was sent). */
  discard: (key: keyof TPatch) => void;
  /** Hands buffered edits over now instead of waiting for the debounce. */
  flush: () => void;
  /** Sends the failed patch again, merged with anything newer. */
  retry: () => void;
  /** Fields handed over but not saved yet (in flight, then pending). */
  outstanding: () => Partial<TPatch>;
  getState: () => AutosaveState;
  /** Clears the debounce timer; buffered edits are dropped. */
  dispose: () => void;
};

function isEmpty(patch: object): boolean {
  return Object.keys(patch).length === 0;
}

export function createAutosaveQueue<TPatch extends object, TResult = unknown>(
  options: AutosaveQueueOptions<TPatch, TResult>,
): AutosaveQueue<TPatch> {
  const {
    send,
    onSend,
    onSuccess,
    onError,
    onChange,
    debounceMs = 800,
    timers = {
      setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
      clearTimeout: (handle) =>
        globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
    },
  } = options;

  let buffer: Partial<TPatch> = {};
  let pending: Partial<TPatch> = {};
  let inFlight: Partial<TPatch> | null = null;
  let status: AutosaveStatus = "idle";
  let timer: unknown = null;
  let state: AutosaveState = { status, unsaved: false };

  function publish() {
    const unsaved = !isEmpty(buffer) || !isEmpty(pending) || inFlight !== null;
    if (state.status === status && state.unsaved === unsaved) return;
    state = { status, unsaved };
    onChange?.();
  }

  function clearTimer() {
    if (timer === null) return;
    timers.clearTimeout(timer);
    timer = null;
  }

  function kick() {
    if (inFlight || isEmpty(pending)) return;
    const patch = pending as TPatch;
    inFlight = pending;
    pending = {};
    status = "saving";
    onSend?.(patch);
    publish();
    send(patch).then(
      (result) => {
        inFlight = null;
        onSuccess?.(result);
        if (isEmpty(pending)) status = "saved";
        kick();
        publish();
      },
      (error: unknown) => {
        // Newer edits win over the failed patch's fields.
        pending = { ...inFlight, ...pending };
        inFlight = null;
        status = "error";
        onError?.(error);
        publish();
      },
    );
  }

  function flush() {
    clearTimer();
    if (!isEmpty(buffer)) {
      pending = { ...pending, ...buffer };
      buffer = {};
    }
    // After a failure, a new edit also sends the failed fields again.
    kick();
    publish();
  }

  return {
    queue(patch, { immediate = false } = {}) {
      buffer = { ...buffer, ...patch };
      if (immediate) {
        flush();
        return;
      }
      clearTimer();
      timer = timers.setTimeout(() => {
        timer = null;
        flush();
      }, debounceMs);
      publish();
    },
    discard(key) {
      if (!(key in buffer)) return;
      buffer = { ...buffer };
      delete buffer[key];
      if (isEmpty(buffer)) clearTimer();
      publish();
    },
    flush,
    retry: flush,
    outstanding: () => ({ ...inFlight, ...pending }),
    getState: () => state,
    dispose: clearTimer,
  };
}

/**
 * `current` with each field of `failed` put back to its server-confirmed
 * value: what a cache that showed patches optimistically holds once they
 * fail, so readers elsewhere see only saved values.
 */
export function revertFields<TConfirmed extends object, T extends TConfirmed>(
  current: T,
  confirmed: TConfirmed,
  failed: Partial<TConfirmed>,
): T {
  const reverted: Partial<TConfirmed> = {};
  for (const key of Object.keys(failed) as (keyof TConfirmed)[]) {
    reverted[key] = confirmed[key];
  }
  return { ...current, ...reverted };
}
