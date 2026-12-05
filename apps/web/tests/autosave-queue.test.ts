import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createAutosaveQueue,
  revertFields,
} from "@/components/widget-settings/autosave-queue";

type Patch = { agentName?: string; greeting?: string; color?: string };

/** A send() whose calls resolve or reject when the test says so. */
function controlledSend() {
  const calls: {
    patch: Patch;
    resolve: (value: Patch) => void;
    reject: (error: unknown) => void;
  }[] = [];
  const send = vi.fn(
    (patch: Patch) =>
      new Promise<Patch>((resolve, reject) => {
        calls.push({ patch, resolve, reject });
      }),
  );
  return { send, calls };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

describe("createAutosaveQueue", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("debounces text edits into one request", async () => {
    const { send, calls } = controlledSend();
    const queue = createAutosaveQueue<Patch, Patch>({ send, debounceMs: 800 });

    queue.queue({ agentName: "A" });
    await vi.advanceTimersByTimeAsync(500);
    queue.queue({ agentName: "Ab" });
    await vi.advanceTimersByTimeAsync(799);
    expect(send).not.toHaveBeenCalled();
    expect(queue.getState()).toEqual({ status: "idle", unsaved: true });

    await vi.advanceTimersByTimeAsync(1);
    expect(calls.map((call) => call.patch)).toEqual([{ agentName: "Ab" }]);
    expect(queue.getState().status).toBe("saving");

    calls[0]!.resolve({});
    await settle();
    expect(queue.getState()).toEqual({ status: "saved", unsaved: false });
  });

  it("sends immediate edits at once, with anything buffered", () => {
    const { send, calls } = controlledSend();
    const queue = createAutosaveQueue<Patch, Patch>({ send });

    queue.queue({ greeting: "Hi" });
    queue.queue({ color: "red" }, { immediate: true });
    expect(calls.map((call) => call.patch)).toEqual([
      { greeting: "Hi", color: "red" },
    ]);
  });

  it("keeps one request in flight and coalesces the rest, latest wins", async () => {
    const { send, calls } = controlledSend();
    const sent: Patch[] = [];
    const queue = createAutosaveQueue<Patch, Patch>({
      send,
      onSend: (patch) => sent.push(patch),
    });

    queue.queue({ color: "red" }, { immediate: true });
    queue.queue({ color: "green" }, { immediate: true });
    queue.queue({ agentName: "Bo" }, { immediate: true });
    queue.queue({ color: "blue" }, { immediate: true });
    expect(calls).toHaveLength(1);
    expect(queue.outstanding()).toEqual({
      color: "blue",
      agentName: "Bo",
    });

    calls[0]!.resolve({});
    await settle();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.patch).toEqual({ color: "blue", agentName: "Bo" });
    expect(queue.getState().status).toBe("saving");

    calls[1]!.resolve({});
    await settle();
    expect(sent).toEqual([
      { color: "red" },
      { color: "blue", agentName: "Bo" },
    ]);
    expect(queue.getState()).toEqual({ status: "saved", unsaved: false });
  });

  it("holds a failed patch and retries it merged with newer edits", async () => {
    const { send, calls } = controlledSend();
    const onError = vi.fn();
    const queue = createAutosaveQueue<Patch, Patch>({ send, onError });

    queue.queue({ color: "red", agentName: "Bo" }, { immediate: true });
    calls[0]!.reject(new TypeError("offline"));
    await settle();
    expect(onError).toHaveBeenCalledOnce();
    expect(queue.getState()).toEqual({ status: "error", unsaved: true });
    expect(queue.outstanding()).toEqual({ color: "red", agentName: "Bo" });

    queue.queue({ agentName: "Bob" });
    queue.retry();
    expect(calls[1]!.patch).toEqual({ color: "red", agentName: "Bob" });

    calls[1]!.resolve({});
    await settle();
    expect(queue.getState()).toEqual({ status: "saved", unsaved: false });
  });

  it("merges a failure with edits that piled up behind it", async () => {
    const { send, calls } = controlledSend();
    const queue = createAutosaveQueue<Patch, Patch>({ send });

    queue.queue({ color: "red", greeting: "Hi" }, { immediate: true });
    queue.queue({ color: "green" }, { immediate: true });
    calls[0]!.reject(new Error("500"));
    await settle();
    expect(calls).toHaveLength(1);
    expect(queue.outstanding()).toEqual({ color: "green", greeting: "Hi" });

    queue.retry();
    expect(calls[1]!.patch).toEqual({ color: "green", greeting: "Hi" });
  });

  it("drops a buffered edit that became invalid", async () => {
    const { send } = controlledSend();
    const queue = createAutosaveQueue<Patch, Patch>({ send });

    queue.queue({ agentName: "B" });
    queue.discard("agentName");
    expect(queue.getState().unsaved).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(send).not.toHaveBeenCalled();
  });

  it("flushes buffered edits on demand", () => {
    const { send, calls } = controlledSend();
    const queue = createAutosaveQueue<Patch, Patch>({ send });

    queue.queue({ greeting: "Hello" });
    queue.flush();
    expect(calls[0]!.patch).toEqual({ greeting: "Hello" });
    queue.flush();
    expect(calls).toHaveLength(1);
  });

  it("reports each response and notifies on state changes", async () => {
    const { send, calls } = controlledSend();
    const onSuccess = vi.fn();
    const onChange = vi.fn();
    const queue = createAutosaveQueue<Patch, Patch>({
      send,
      onSuccess,
      onChange,
    });

    queue.queue({ color: "red" }, { immediate: true });
    calls[0]!.resolve({ color: "red" });
    await settle();
    expect(onSuccess).toHaveBeenCalledWith({ color: "red" });
    expect(onChange.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});

describe("revertFields", () => {
  it("puts only the failed fields back to their confirmed values", () => {
    const current = {
      agentName: "Unsaved",
      greeting: "Hi",
      color: "red",
      allowedDomains: ["a.example"],
    };
    const confirmed = { agentName: "Saved", greeting: "Hello", color: "blue" };

    expect(
      revertFields(current, confirmed, { agentName: "Unsaved", color: "red" }),
    ).toEqual({
      agentName: "Saved",
      greeting: "Hi",
      color: "blue",
      allowedDomains: ["a.example"],
    });
    expect(current.agentName).toBe("Unsaved");
  });

  it("reverts what a failed request handed back to pending", async () => {
    vi.useFakeTimers();
    const { send, calls } = controlledSend();
    const queue = createAutosaveQueue<Patch, Patch>({ send });
    const confirmed = { agentName: "Saved", greeting: "Hello", color: "blue" };
    // The cache shows what was sent, as the page's onSend writes it.
    let cache = { ...confirmed, color: "red" };

    queue.queue({ color: "red" }, { immediate: true });
    queue.queue({ greeting: "Hey" });
    calls[0]!.reject(new Error("offline"));
    await settle();
    expect(queue.getState().status).toBe("error");
    // The buffered greeting was never sent, so the cache never showed it.
    expect(queue.outstanding()).toEqual({ color: "red" });
    cache = revertFields(cache, confirmed, queue.outstanding());
    expect(cache).toEqual(confirmed);
    vi.useRealTimers();
  });
});
