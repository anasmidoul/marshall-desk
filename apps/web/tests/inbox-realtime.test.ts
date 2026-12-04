import type {
  ConversationDetail,
  ConversationSummary,
} from "@marshal-desk/contract";
import type {
  ConversationActivityEvent,
  ConversationMessage,
} from "@marshal-desk/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyActivityToList,
  applyMessageToDetail,
  applyState,
  entersWaiting,
  insertMessage,
} from "@/components/realtime/inbox-cache";
import { TypingStore } from "@/components/realtime/typing-store";
import { badgedTitle } from "@/lib/notifications/tab-badge";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

function message(
  id: string,
  createdAt: string,
  overrides: Partial<ConversationMessage> = {},
): ConversationMessage {
  return {
    id,
    conversationId: A,
    sender: "visitor",
    body: `message ${id}`,
    createdAt,
    authorName: null,
    event: null,
    ...overrides,
  };
}

function summary(
  id: string,
  overrides: Partial<ConversationSummary> = {},
): ConversationSummary {
  return {
    id,
    state: "agent",
    visitor: { id: `visitor-${id}` } as ConversationSummary["visitor"],
    startedAt: "2026-12-01T10:00:00.000Z",
    lastActivityAt: "2026-12-01T10:00:00.000Z",
    closedAt: null,
    latestMessage: message("m1", "2026-12-01T10:00:00.000Z", {
      conversationId: id,
    }),
    unread: false,
    messageCount: 1,
    ...overrides,
  };
}

function activity(
  overrides: Partial<ConversationActivityEvent> = {},
): ConversationActivityEvent {
  return {
    type: "conversation.activity",
    conversationId: A,
    state: "agent",
    lastActivityAt: "2026-12-01T10:05:00.000Z",
    latestMessage: message("m2", "2026-12-01T10:05:00.000Z"),
    created: false,
    ...overrides,
  };
}

describe("insertMessage", () => {
  const first = message("m1", "2026-12-01T10:00:00.000Z");
  const third = message("m3", "2026-12-01T10:10:00.000Z");

  it("keeps createdAt order", () => {
    const second = message("m2", "2026-12-01T10:05:00.000Z");
    expect(insertMessage([first, third], second).map((m) => m.id)).toEqual([
      "m1",
      "m2",
      "m3",
    ]);
  });

  it("dedupes by id and returns the same array", () => {
    const list = [first, third];
    expect(insertMessage(list, { ...first })).toBe(list);
  });
});

describe("applyMessageToDetail", () => {
  const detail: ConversationDetail = {
    ...summary(A),
    messages: [message("m1", "2026-12-01T10:00:00.000Z")],
  };

  it("appends a message and updates the preview, count and activity", () => {
    const next = applyMessageToDetail(
      detail,
      message("m2", "2026-12-01T10:05:00.000Z"),
    );
    expect(next.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(next.latestMessage?.id).toBe("m2");
    expect(next.messageCount).toBe(2);
    expect(next.lastActivityAt).toBe("2026-12-01T10:05:00.000Z");
  });

  it("doesn't count system lines or make them the preview", () => {
    const next = applyMessageToDetail(
      detail,
      message("s1", "2026-12-01T10:05:00.000Z", {
        sender: "system",
        event: "waiting",
      }),
    );
    expect(next.messages).toHaveLength(2);
    expect(next.latestMessage?.id).toBe("m1");
    expect(next.messageCount).toBe(1);
  });

  it("ignores a duplicate (the reply already stored by the mutation)", () => {
    expect(applyMessageToDetail(detail, detail.messages[0]!)).toBe(detail);
  });

  it("ignores another conversation's message", () => {
    expect(
      applyMessageToDetail(
        detail,
        message("x", "2026-12-01T10:05:00.000Z", { conversationId: B }),
      ),
    ).toBe(detail);
  });
});

describe("applyState", () => {
  it("sets the state and closedAt", () => {
    const closed = applyState(summary(A), "closed", "2026-12-01T11:00:00.000Z");
    expect(closed.state).toBe("closed");
    expect(closed.closedAt).toBe("2026-12-01T11:00:00.000Z");
    expect(
      applyState(closed, "human", "2026-12-01T12:00:00.000Z").closedAt,
    ).toBe(null);
  });
});

describe("applyActivityToList", () => {
  const list = [summary(A), summary(B)];

  it("patches state, activity, preview and count; a visitor message is unread", () => {
    const { list: next, refetch } = applyActivityToList(
      list,
      activity({ state: "waiting" }),
      null,
    );
    expect(refetch).toBe(false);
    expect(next[0]).toMatchObject({
      state: "waiting",
      lastActivityAt: "2026-12-01T10:05:00.000Z",
      unread: true,
      messageCount: 2,
    });
    expect(next[0]!.latestMessage?.id).toBe("m2");
    expect(next[1]).toBe(list[1]);
  });

  it("keeps the open, focused conversation read", () => {
    const { list: next } = applyActivityToList(list, activity(), A);
    expect(next[0]!.unread).toBe(false);
  });

  it("doesn't mark the owner's own reply unread", () => {
    const { list: next } = applyActivityToList(
      list,
      activity({
        state: "human",
        latestMessage: message("m2", "2026-12-01T10:05:00.000Z", {
          sender: "owner",
        }),
      }),
      null,
    );
    expect(next[0]!.unread).toBe(false);
  });

  it("counts a repeated activity once", () => {
    const once = applyActivityToList(list, activity(), null).list;
    const twice = applyActivityToList(once, activity(), null).list;
    expect(twice[0]!.messageCount).toBe(2);
  });

  it("asks for a refetch for a new or unknown conversation", () => {
    expect(
      applyActivityToList(list, activity({ created: true }), null),
    ).toEqual({ list, refetch: true });
    expect(
      applyActivityToList(
        list,
        activity({ conversationId: "00000000-0000-4000-8000-00000000000c" }),
        null,
      ).refetch,
    ).toBe(true);
  });
});

describe("entersWaiting", () => {
  it("is true for a new conversation that starts in Waiting", () => {
    expect(
      entersWaiting(activity({ state: "waiting", created: true }), undefined),
    ).toBe(true);
  });

  it("is true for a known conversation that wasn't waiting", () => {
    expect(entersWaiting(activity({ state: "waiting" }), "agent")).toBe(true);
    expect(entersWaiting(activity({ state: "waiting" }), "waiting")).toBe(
      false,
    );
  });

  it("uses the handoff line when the conversation isn't known", () => {
    expect(entersWaiting(activity({ state: "waiting" }), undefined)).toBe(
      false,
    );
    expect(
      entersWaiting(
        activity({
          state: "waiting",
          latestMessage: message("s", "2026-12-01T10:05:00.000Z", {
            sender: "system",
            event: "waiting",
          }),
        }),
        undefined,
      ),
    ).toBe(true);
  });

  it("is false outside Waiting", () => {
    expect(
      entersWaiting(activity({ state: "human", created: true }), "agent"),
    ).toBe(false);
  });
});

describe("TypingStore", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("expires a typing state without a refresh", () => {
    const store = new TypingStore(6_000);
    const listener = vi.fn();
    store.subscribe(listener);
    store.set(A, true);
    expect(store.getSnapshot().has(A)).toBe(true);
    vi.advanceTimersByTime(4_000);
    store.set(A, true); // refresh
    vi.advanceTimersByTime(4_000);
    expect(store.getSnapshot().has(A)).toBe(true);
    vi.advanceTimersByTime(2_001);
    expect(store.getSnapshot().has(A)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("clears at once on stop", () => {
    const store = new TypingStore();
    store.set(A, true);
    store.set(B, true);
    store.set(A, false);
    expect([...store.getSnapshot()]).toEqual([B]);
    store.clear();
    expect(store.getSnapshot().size).toBe(0);
  });
});

describe("badgedTitle", () => {
  it("prefixes and restores the title", () => {
    expect(badgedTitle("Inbox · MarshallDesk", 3)).toBe(
      "(3) Inbox · MarshallDesk",
    );
    expect(badgedTitle("(3) Inbox · MarshallDesk", 4)).toBe(
      "(4) Inbox · MarshallDesk",
    );
    expect(badgedTitle("(4) Inbox · MarshallDesk", 0)).toBe(
      "Inbox · MarshallDesk",
    );
    expect(badgedTitle("Inbox", 120)).toBe("(99+) Inbox");
  });
});
