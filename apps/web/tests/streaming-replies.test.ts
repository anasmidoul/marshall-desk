import { describe, expect, it } from "vitest";

import { applyKnowledgeSourceEvent } from "@/components/realtime/knowledge-cache";
import {
  admitStreamEvent,
  applyStreamEvent,
  applyToStore,
  leaveAgent,
  remember,
  STREAM_STALE_MS,
  sweepStale,
  unsavedReplies,
  type StreamingReply,
} from "@/lib/realtime/streaming-replies";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

function event(
  messageId: string,
  seq: number,
  text: string,
  status: "streaming" | "discarded" = "streaming",
) {
  return { messageId, seq, text, status };
}

/** Applies events in order, one millisecond apart from `start`. */
function replay(
  events: ReturnType<typeof event>[],
  start = 1_000,
  initial: StreamingReply[] = [],
): StreamingReply[] {
  return events.reduce(
    (replies, next, i) => applyStreamEvent(replies, next, start + i),
    initial,
  );
}

describe("applyStreamEvent", () => {
  it("keeps the newest text when events arrive out of order", () => {
    const replies = replay([
      event(A, 0, ""),
      event(A, 2, "Hello there"),
      event(A, 1, "Hello"),
    ]);
    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({ seq: 2, text: "Hello there" });
    // Placed where the first event arrived.
    expect(replies[0]!.startedAt).toBe(1_000);
  });

  it("returns the same array for an older event", () => {
    const before = replay([event(A, 3, "Hi")]);
    expect(applyStreamEvent(before, event(A, 1, "H"), 5_000)).toBe(before);
  });

  it("accepts a duplicate seq without adding a second reply", () => {
    const replies = replay([event(A, 1, "Hi"), event(A, 1, "Hi")]);
    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({
      seq: 1,
      text: "Hi",
      lastEventAt: 1_001,
    });
  });

  it("removes a discarded reply and keeps the others", () => {
    const replies = replay([
      event(A, 0, ""),
      event(B, 0, ""),
      event(A, 1, "", "discarded"),
    ]);
    expect(replies.map((reply) => reply.messageId)).toEqual([B]);
  });

  it("ignores a discard older than what's shown", () => {
    const replies = replay([event(A, 4, "Hi"), event(A, 2, "", "discarded")]);
    expect(replies).toHaveLength(1);
  });

  it("ignores a discard for a reply it never saw", () => {
    const before = replay([event(B, 0, "")]);
    expect(applyStreamEvent(before, event(A, 1, "", "discarded"), 9)).toBe(
      before,
    );
  });
});

describe("admitStreamEvent", () => {
  it("drops a late event after a discard", () => {
    const finished = new Set<string>();
    let replies = replay([event(A, 0, "")]);
    const discard = event(A, 1, "", "discarded");
    expect(admitStreamEvent(finished, discard)).toBe(true);
    replies = applyStreamEvent(replies, discard, 2_000);
    expect(replies).toEqual([]);
    // A streaming event published before the discard but delivered after.
    expect(admitStreamEvent(finished, event(A, 2, "Late words"))).toBe(false);
  });

  it("drops a stream event after the final message", () => {
    const finished = new Set<string>();
    remember(finished, A);
    expect(admitStreamEvent(finished, event(A, 9, "More"))).toBe(false);
    expect(admitStreamEvent(finished, event(B, 0, ""))).toBe(true);
  });

  it("forgets the oldest finished IDs past the limit", () => {
    const finished = new Set<string>();
    for (let i = 0; i < 101; i++) remember(finished, `m${i}`);
    expect(finished.size).toBe(100);
    expect(finished.has("m0")).toBe(false);
    expect(finished.has("m100")).toBe(true);
  });
});

describe("applyToStore", () => {
  it("starts empty when the conversation changes", () => {
    const first = applyToStore(
      { key: "c1", replies: [] },
      "c1",
      event(A, 1, "For c1"),
      1,
    );
    const switched = applyToStore(first, "c2", event(B, 0, ""), 2);
    expect(switched.key).toBe("c2");
    expect(switched.replies.map((reply) => reply.messageId)).toEqual([B]);
  });

  it("keeps the conversation's replies otherwise", () => {
    const first = applyToStore(
      { key: "c1", replies: [] },
      "c1",
      event(A, 1, "Hi"),
      1,
    );
    expect(applyToStore(first, "c1", event(B, 0, ""), 2).replies).toHaveLength(
      2,
    );
  });
});

describe("leaveAgent", () => {
  it("empties the store and reports the replies that had text", () => {
    const replies = replay([event(A, 3, "Saved on Handoff"), event(B, 0, "")]);
    const { store, dropped } = leaveAgent({ key: "c1", replies }, "c1");
    expect(store).toEqual({ key: "c1", replies: [] });
    expect(dropped.map((reply) => reply.messageId)).toEqual([A]);
  });

  it("reports nothing for another conversation's replies", () => {
    const replies = replay([event(A, 3, "Other conversation")]);
    expect(leaveAgent({ key: "c1", replies }, "c2").dropped).toEqual([]);
  });
});

describe("sweepStale", () => {
  const now = 100_000;
  const cutoff = now - STREAM_STALE_MS;

  it("reports the replies with no event since the cutoff", () => {
    const fresh = applyStreamEvent([], event(A, 1, "Hello"), cutoff + 1);
    const both = applyStreamEvent(fresh, event(B, 0, ""), cutoff - 1);
    const { kept, dropped } = sweepStale(both, cutoff);
    expect(kept.map((reply) => reply.messageId)).toEqual([A]);
    expect(dropped.map((reply) => reply.messageId)).toEqual([B]);
  });

  it("keeps the same array when nothing is stale", () => {
    const replies = replay([event(A, 1, "Hi")], cutoff);
    const result = sweepStale(replies, cutoff);
    expect(result.kept).toBe(replies);
    expect(result.dropped).toEqual([]);
  });

  it("outlasts the agent pipeline's 50 s deadline", () => {
    expect(STREAM_STALE_MS).toBeGreaterThan(50_000);
  });
});

describe("unsavedReplies", () => {
  const replies = replay([event(A, 2, "Saved text"), event(B, 0, "")]);

  it("drops a reply once its message is saved", () => {
    expect(
      unsavedReplies(replies, [{ id: "other" }, { id: A }]).map(
        (reply) => reply.messageId,
      ),
    ).toEqual([B]);
  });

  it("keeps every reply with no messages loaded", () => {
    expect(unsavedReplies(replies, undefined)).toBe(replies);
    expect(unsavedReplies(replies, [])).toBe(replies);
  });

  it("covers a stream event that arrives after the final message", () => {
    // The hook ignores it (finished IDs); even if applied, the saved
    // message hides the bubble.
    const late = applyStreamEvent(replies, event(A, 3, "Saved text!"), 9_000);
    expect(
      unsavedReplies(late, [{ id: A }]).map((reply) => reply.messageId),
    ).toEqual([B]);
  });
});

describe("applyKnowledgeSourceEvent", () => {
  const list = [
    {
      id: A,
      title: "Pricing",
      status: "processing" as const,
      failureReason: null,
      updatedAt: "2026-12-07T10:00:00.000Z",
    },
    {
      id: B,
      title: "FAQ",
      status: "ready" as const,
      failureReason: null,
      updatedAt: "2026-12-07T09:00:00.000Z",
    },
  ];

  it("patches the source's status from a newer event", () => {
    const next = applyKnowledgeSourceEvent(list, {
      sourceId: A,
      status: "failed",
      failureReason: "Couldn't read the file.",
      updatedAt: "2026-12-07T10:00:05.000Z",
    });
    expect(next?.[0]).toEqual({
      ...list[0],
      status: "failed",
      failureReason: "Couldn't read the file.",
      updatedAt: "2026-12-07T10:00:05.000Z",
    });
    expect(next?.[1]).toBe(list[1]);
  });

  it("leaves the list as it is for an older event", () => {
    expect(
      applyKnowledgeSourceEvent(list, {
        sourceId: A,
        status: "ready",
        failureReason: null,
        updatedAt: "2026-12-07T09:59:59.000Z",
      }),
    ).toBe(list);
  });

  it("returns null for a source not in the list", () => {
    expect(
      applyKnowledgeSourceEvent(list, {
        sourceId: "33333333-3333-4333-8333-333333333333",
        status: "ready",
        failureReason: null,
        updatedAt: "2026-12-07T10:00:00.000Z",
      }),
    ).toBeNull();
  });
});
