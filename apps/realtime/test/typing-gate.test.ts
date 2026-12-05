import { describe, expect, it } from "vitest";

import { TypingGate } from "../src/typing-gate";

describe("TypingGate", () => {
  it("drops a repeat of the same value within 1 s", () => {
    const gate = new TypingGate();
    expect(gate.allow("c1", true, 0)).toBe(true);
    expect(gate.allow("c1", true, 500)).toBe(false);
    expect(gate.allow("c1", true, 1000)).toBe(true);
  });

  it("relays at most 2 events per second per connection", () => {
    const gate = new TypingGate();
    expect(gate.allow("c1", true, 0)).toBe(true);
    expect(gate.allow("c1", false, 10)).toBe(true);
    expect(gate.allow("c1", true, 20)).toBe(false);
    expect(gate.allow("c1", false, 900)).toBe(false);
    // The first event left the window.
    expect(gate.allow("c1", true, 1000)).toBe(true);
    // Over the cap, but "stopped" after a relayed "typing" always passes.
    expect(gate.allow("c1", false, 1005)).toBe(true);
    // A repeat "stopped" is still deduped.
    expect(gate.allow("c1", false, 1010)).toBe(false);
  });

  it("never drops the stop that ends a relayed typing", () => {
    const gate = new TypingGate();
    expect(gate.allow("c1", false, 0)).toBe(true);
    expect(gate.allow("c1", true, 100)).toBe(true);
    // Cap reached; this "stopped" must still pass so no indicator is left on.
    expect(gate.allow("c1", false, 200)).toBe(true);
    // But a further "typing" inside the window is capped.
    expect(gate.allow("c1", true, 300)).toBe(false);
  });

  it("caps an alternating flood", () => {
    const gate = new TypingGate();
    let relayed = 0;
    for (let t = 0; t < 10_000; t += 10) {
      if (gate.allow("c1", (t / 10) % 2 === 0, t)) relayed++;
    }
    expect(relayed).toBeLessThanOrEqual(20);
  });

  it("keeps connections apart and forgets closed ones", () => {
    const gate = new TypingGate();
    expect(gate.allow("c1", true, 0)).toBe(true);
    expect(gate.allow("c2", true, 0)).toBe(true);
    gate.forget("c1");
    expect(gate.allow("c1", true, 1)).toBe(true);
  });
});
