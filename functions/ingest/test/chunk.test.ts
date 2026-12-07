import { describe, expect, it } from "vitest";

import { CHUNK_DEFAULTS, chunkText, normaliseText } from "../src/chunk";

const sentence = (i: number) =>
  `Sentence number ${i} explains one more detail of the refund policy.`;

describe("normaliseText", () => {
  it("collapses whitespace, trims lines and drops control characters", () => {
    expect(normaliseText("  a\t\t b \r\n\r\n\r\n\n c\u0000d  ")).toBe(
      "a b\n\ncd",
    );
  });
});

describe("chunkText", () => {
  it("returns nothing for empty or blank pages", () => {
    expect(chunkText([])).toEqual([]);
    expect(chunkText(["", "  \n\n \t"])).toEqual([]);
  });

  it("keeps a short text as one chunk", () => {
    expect(chunkText(["# Shipping\n\nTwo working days."])).toEqual([
      "# Shipping\n\nTwo working days.",
    ]);
  });

  it("never exceeds maxChars and keeps order", () => {
    const text = Array.from({ length: 200 }, (_, i) => sentence(i)).join(" ");
    const chunks = chunkText([text]);
    expect(chunks.length).toBeGreaterThan(5);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(CHUNK_DEFAULTS.maxChars);
    }
    const firstIndex = (chunk: string) =>
      Number(/Sentence number (\d+)/.exec(chunk)?.[1]);
    const starts = chunks.map(firstIndex);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    // Every sentence survives.
    for (let i = 0; i < 200; i++) {
      expect(chunks.some((chunk) => chunk.includes(sentence(i)))).toBe(true);
    }
  });

  it("overlaps consecutive chunks by up to overlapChars, at word boundaries", () => {
    const text = Array.from({ length: 60 }, (_, i) => sentence(i)).join(" ");
    const chunks = chunkText([text], { maxChars: 300, overlapChars: 80 });
    for (let i = 1; i < chunks.length; i++) {
      const previous = chunks[i - 1] ?? "";
      const current = chunks[i] ?? "";
      // The next chunk starts with a tail of the previous one.
      let shared = 0;
      for (let n = Math.min(80, previous.length); n > 0; n--) {
        if (current.startsWith(previous.slice(previous.length - n))) {
          shared = n;
          break;
        }
      }
      expect(shared).toBeGreaterThan(0);
      expect(shared).toBeLessThanOrEqual(80);
      expect(current[0]).not.toBe(" ");
    }
  });

  it("packs whole paragraphs and splits only paragraphs that are too long", () => {
    const short = "Short paragraph.";
    const long = Array.from({ length: 30 }, (_, i) => sentence(i)).join(" ");
    const chunks = chunkText([`${short}\n\n${long}`], {
      maxChars: 500,
      overlapChars: 0,
    });
    expect(chunks[0]?.startsWith(`${short}\n\n`)).toBe(true);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(500);
  });

  it("cuts words longer than maxChars", () => {
    const chunks = chunkText(["x".repeat(2500)], {
      maxChars: 1000,
      overlapChars: 100,
    });
    // The last piece has room for 100 characters of overlap, cut between
    // characters since there is no whitespace.
    expect(chunks.map((chunk) => chunk.length)).toEqual([1000, 1000, 600]);
  });

  it("cuts long words between code points, never inside a surrogate pair", () => {
    // 😀 is two UTF-16 units: an odd maxChars would land inside a pair.
    const emoji = "😀".repeat(30);
    const chunks = chunkText([emoji], { maxChars: 11, overlapChars: 5 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(11);
      expect(chunk).toMatch(/^(?:😀)+$/u);
    }
  });

  it("splits CJK text at 。！？ and overlaps it without whitespace", () => {
    const sentences = Array.from(
      { length: 40 },
      (_, i) => `退款将在十四个工作日内处理完毕第${i}条！`,
    );
    const text = sentences.join("");
    const chunks = chunkText([text], { maxChars: 100, overlapChars: 30 });
    expect(chunks.length).toBeGreaterThan(5);
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i] ?? "";
      expect(chunk.length).toBeLessThanOrEqual(100);
      // Joined back without inserting spaces.
      expect(chunk).not.toMatch(/\s/);
      if (i > 0) {
        const previous = chunks[i - 1] ?? "";
        // Starts with a tail of the previous chunk.
        let shared = 0;
        for (let n = Math.min(30, previous.length); n > 0; n--) {
          if (chunk.startsWith(previous.slice(previous.length - n))) {
            shared = n;
            break;
          }
        }
        expect(shared).toBeGreaterThan(0);
      }
    }
    // Every sentence survives whole in some chunk.
    for (const sentence of sentences) {
      expect(chunks.some((chunk) => chunk.includes(sentence))).toBe(true);
    }
  });

  it("keeps the space after a CJK terminator that had one", () => {
    const text = `${"句子。".repeat(40)} Next sentence here. ${"句子。".repeat(40)}`;
    const chunks = chunkText([text], { maxChars: 200, overlapChars: 0 });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]).toContain(
      "句子。句子。 Next sentence here. 句子。句子。",
    );
  });

  it("runs pages on in order and skips blank pages", () => {
    const chunks = chunkText(["Page one.", "   ", "Page three."]);
    expect(chunks).toEqual(["Page one.\n\nPage three."]);
  });

  it("rejects an overlap that is not smaller than maxChars", () => {
    expect(() => chunkText(["a"], { maxChars: 10, overlapChars: 10 })).toThrow(
      RangeError,
    );
  });
});
