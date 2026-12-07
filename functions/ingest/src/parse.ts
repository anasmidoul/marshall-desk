// Turns a stored object's bytes into text, one string per page (PDF) or one
// string for the whole file (Markdown, TXT). A file that can't be read gives a
// reason for the owner instead of an error.
import { getDocumentProxy } from "unpdf";

export type SourceExtension = "pdf" | "md" | "markdown" | "txt";

export type ParseResult =
  { ok: true; pages: string[] } | { ok: false; reason: string };

/** Reasons shown to the owner on a Failed source. */
export const REASONS = {
  empty: "The file is empty.",
  noText:
    "No readable text found. Upload a PDF with selectable text; scanned pages aren't supported.",
  corrupt:
    "This PDF couldn't be read. It may be damaged; export it again and upload it.",
  encrypted:
    "This PDF is password-protected. Remove the password and upload it again.",
  tooLarge: "This file is larger than 10 MB. Upload a smaller file.",
  tooManyChunks:
    "This source is too long to index. Split it into smaller files and upload them separately.",
  tooManyPages:
    "This PDF has more than 500 pages. Split it into smaller files and upload them separately.",
  timedOut:
    "This PDF took too long to read. Split it into smaller files or export it again, then upload it.",
  unavailable: "Couldn't index this source right now. Try uploading it again.",
} as const;

export type ParseLimits = {
  /** Longest a PDF may take to read; well inside the function's run time. */
  timeoutMs: number;
  /** Most pages a PDF may have (REASONS.tooManyPages names the number). */
  maxPages: number;
};

export const PARSE_LIMITS: ParseLimits = { timeoutMs: 30_000, maxPages: 500 };

type PdfDocument = Awaited<ReturnType<typeof getDocumentProxy>>;

/** Lets timers run: PDF.js work is a chain of promises that never yields on its own. */
const yieldToEventLoop = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

/** One page's text, as unpdf's extractText builds it. */
async function pageText(pdf: PdfDocument, pageNumber: number) {
  const content = await (await pdf.getPage(pageNumber)).getTextContent();
  return content.items
    .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""))
    .join("");
}

/**
 * Reads a PDF page by page, giving up once `limits.timeoutMs` has passed.
 * PDF.js runs on the main thread here (no worker) and its work is all
 * promise continuations, so a timer alone would never fire before it ends:
 * the loop yields to the event loop between pages and checks the deadline.
 * The opening itself runs against a timer too.
 */
async function parsePdf(
  bytes: Uint8Array,
  limits: ParseLimits,
): Promise<ParseResult> {
  const deadline = performance.now() + limits.timeoutMs;
  const timedOut = { ok: false, reason: REASONS.timedOut } as const;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pdf: PdfDocument | undefined;
  // PDF.js may take ownership of the buffer: hand it a copy.
  const loading = getDocumentProxy(new Uint8Array(bytes));
  try {
    const opened = await Promise.race([
      loading,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), limits.timeoutMs);
      }),
    ]);
    if (!opened) {
      // Still opening: destroy it whenever it gets there.
      loading.then((late) => late.loadingTask.destroy()).catch(() => {});
      return timedOut;
    }
    pdf = opened;
    if (pdf.numPages > limits.maxPages) {
      return { ok: false, reason: REASONS.tooManyPages };
    }
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      await yieldToEventLoop();
      if (performance.now() > deadline) return timedOut;
      pages.push(await pageText(pdf, pageNumber));
    }
    if (pages.every((page) => page.trim() === "")) {
      return { ok: false, reason: REASONS.noText };
    }
    return { ok: true, pages };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "PasswordException") {
      return { ok: false, reason: REASONS.encrypted };
    }
    // InvalidPDFException, and anything else PDF.js chokes on: the file is
    // the problem, so retrying won't help.
    return { ok: false, reason: REASONS.corrupt };
  } finally {
    clearTimeout(timer);
    await pdf?.loadingTask.destroy().catch(() => {});
  }
}

export async function parseSource(
  bytes: Uint8Array,
  extension: SourceExtension,
  limits: ParseLimits = PARSE_LIMITS,
): Promise<ParseResult> {
  if (bytes.length === 0) return { ok: false, reason: REASONS.empty };
  if (extension === "pdf") return parsePdf(bytes, limits);
  // Invalid sequences become U+FFFD; a BOM is dropped.
  const text = new TextDecoder("utf-8").decode(bytes);
  if (text.trim() === "") return { ok: false, reason: REASONS.empty };
  return { ok: true, pages: [text] };
}
