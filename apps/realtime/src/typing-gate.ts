/**
 * Which browser typing events a room relays, per connection, in memory (best
 * effort; a hibernated room starts over). Free of partyserver imports so
 * Vitest can run it in Node.
 *
 * - A repeat of the same value within {@link TYPING_REPEAT_WINDOW_MS} is
 *   dropped (clients resend "typing" while the user keeps writing).
 * - At most {@link TYPING_MAX_PER_WINDOW} events per connection within
 *   {@link TYPING_RATE_WINDOW_MS} are relayed; the rest are dropped, so one
 *   socket can't flood a room by alternating values. A "stopped" that ends a
 *   relayed "typing" always passes.
 */

/** Repeats of the same typing value within this window are not relayed. */
export const TYPING_REPEAT_WINDOW_MS = 1000;
/** Window of the per-connection rate cap. */
export const TYPING_RATE_WINDOW_MS = 1000;
/** Typing events relayed per connection within the rate window. */
export const TYPING_MAX_PER_WINDOW = 2;

type ConnectionTyping = {
  last: { typing: boolean; at: number } | null;
  /** Times of the relayed events inside the current rate window. */
  relayedAt: number[];
};

export class TypingGate {
  #connections = new Map<string, ConnectionTyping>();

  /** True when this event should be relayed; records it if so. */
  allow(connectionId: string, typing: boolean, now: number = Date.now()) {
    let entry = this.#connections.get(connectionId);
    if (!entry) {
      entry = { last: null, relayedAt: [] };
      this.#connections.set(connectionId, entry);
    }
    const { last } = entry;
    if (
      last &&
      last.typing === typing &&
      now - last.at < TYPING_REPEAT_WINDOW_MS
    ) {
      return false;
    }
    entry.relayedAt = entry.relayedAt.filter(
      (at) => now - at < TYPING_RATE_WINDOW_MS,
    );
    // Over the cap, still let "stopped" through after a relayed "typing", so
    // receivers don't show a stale indicator until their own expiry. Bounded:
    // the next exemption needs another "typing" to pass the cap first.
    const stopsRelayedTyping = !typing && last?.typing === true;
    if (
      entry.relayedAt.length >= TYPING_MAX_PER_WINDOW &&
      !stopsRelayedTyping
    ) {
      return false;
    }
    entry.relayedAt.push(now);
    entry.last = { typing, at: now };
    return true;
  }

  forget(connectionId: string) {
    this.#connections.delete(connectionId);
  }
}
