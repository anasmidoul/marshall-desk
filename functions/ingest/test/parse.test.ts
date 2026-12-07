import { describe, expect, it } from "vitest";

import { PARSE_LIMITS, parseSource, REASONS } from "../src/parse";
import {
  BLANK_PDF,
  buildMultiPagePdf,
  CORRUPT_PDF,
  TEXT_PDF,
} from "./fixtures";

const encode = (text: string) => new TextEncoder().encode(text);

describe("parseSource", () => {
  it("reads the text of a PDF page by page", async () => {
    const result = await parseSource(TEXT_PDF, "pdf");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.pages).toHaveLength(1);
      expect(result.pages[0]).toContain("Refunds are issued within 14 days.");
    }
  });

  it("fails a PDF with no text (scanned/image-only) with 'No readable text found'", async () => {
    const result = await parseSource(BLANK_PDF, "pdf");
    expect(result).toEqual({ ok: false, reason: REASONS.noText });
    expect(REASONS.noText).toContain("No readable text found");
  });

  it("fails a corrupt PDF with a readable reason", async () => {
    expect(await parseSource(CORRUPT_PDF, "pdf")).toEqual({
      ok: false,
      reason: REASONS.corrupt,
    });
  });

  it("fails empty files", async () => {
    expect(await parseSource(new Uint8Array(), "pdf")).toEqual({
      ok: false,
      reason: REASONS.empty,
    });
    expect(await parseSource(encode(" \n\t "), "txt")).toEqual({
      ok: false,
      reason: REASONS.empty,
    });
  });

  it("decodes Markdown and text as UTF-8", async () => {
    expect(await parseSource(encode("# Café\n\nOuvert."), "md")).toEqual({
      ok: true,
      pages: ["# Café\n\nOuvert."],
    });
  });

  it("refuses a PDF with more pages than the limit", async () => {
    expect(PARSE_LIMITS.maxPages).toBe(500);
    expect(REASONS.tooManyPages).toContain(String(PARSE_LIMITS.maxPages));
    const pdf = buildMultiPagePdf(3);
    expect(
      await parseSource(pdf, "pdf", { ...PARSE_LIMITS, maxPages: 2 }),
    ).toEqual({ ok: false, reason: REASONS.tooManyPages });
    const read = await parseSource(pdf, "pdf", {
      ...PARSE_LIMITS,
      maxPages: 3,
    });
    expect(read).toEqual({
      ok: true,
      pages: ["Page 1.", "Page 2.", "Page 3."],
    });
  });

  it("gives up on a PDF that takes longer than the timeout", async () => {
    expect(PARSE_LIMITS.timeoutMs).toBe(30_000);
    const pdf = buildMultiPagePdf(200);
    expect(
      await parseSource(pdf, "pdf", { ...PARSE_LIMITS, timeoutMs: 1 }),
    ).toEqual({ ok: false, reason: REASONS.timedOut });
    // The same file within the default limit reads fine.
    const read = await parseSource(pdf, "pdf");
    expect(read.ok && read.pages).toHaveLength(200);
  });

  it("keeps every reason short", () => {
    for (const reason of Object.values(REASONS)) {
      expect(reason.length).toBeLessThanOrEqual(500);
    }
  });
});
