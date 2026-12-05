/**
 * Which conversations have the visitor typing right now. Typing events come
 * from the workspace room (relayed by the Worker) and the open
 * conversation's room; a state expires when nothing refreshes it, and a
 * visitor message ends it. Framework-free, read with `useSyncExternalStore`.
 */

/** A typing state without a refresh for this long is over. */
export const TYPING_EXPIRY_MS = 6_000;

export class TypingStore {
  private typing: ReadonlySet<string> = new Set();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private listeners = new Set<() => void>();

  constructor(private readonly expiryMs = TYPING_EXPIRY_MS) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** A new Set whenever it changes, so React sees the change. */
  getSnapshot = (): ReadonlySet<string> => this.typing;

  set(conversationId: string, typing: boolean) {
    clearTimeout(this.timers.get(conversationId));
    this.timers.delete(conversationId);
    if (typing) {
      this.timers.set(
        conversationId,
        setTimeout(() => this.set(conversationId, false), this.expiryMs),
      );
    }
    if (this.typing.has(conversationId) === typing) return;
    const next = new Set(this.typing);
    if (typing) next.add(conversationId);
    else next.delete(conversationId);
    this.typing = next;
    for (const listener of this.listeners) listener();
  }

  clear() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    if (this.typing.size === 0) return;
    this.typing = new Set();
    for (const listener of this.listeners) listener();
  }
}
