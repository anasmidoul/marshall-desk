// Splits extracted text into overlapping chunks for embedding. Pure: no I/O,
// same input, same output. Values are recorded in functions/ingest/README.md.

export type ChunkOptions = {
  /** Longest chunk, in characters. */
  maxChars: number;
  /** Characters of the previous chunk repeated at the start of the next. */
  overlapChars: number;
};

export const CHUNK_DEFAULTS: ChunkOptions = {
  maxChars: 1200,
  overlapChars: 200,
};

/** One piece to pack, with the separator that joins it to what precedes it. */
type Unit = { text: string; sep: string };

const PARAGRAPH_SEP = "\n\n";
const SENTENCE_SEP = " ";
/** One capture group, so split() interleaves sentences and separators. */
const SENTENCE_BREAK = /(?<=[.!?…。！？])(\s+)(?=\S)|(?<=[。！？])(?=\S)/u;

/**
 * Normalises whitespace: CRLF to LF, runs of horizontal whitespace to one
 * space, lines trimmed, blank-line runs to one blank line. Removes control
 * characters (Postgres text rejects NUL) and lone surrogates.
 */
export function normaliseText(text: string): string {
  return (
    text
      .replace(/\r\n?/g, "\n")
      // C0/C1 controls except tab and newline, and unpaired surrogates.
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]|\p{Cs}/gu, "")
      .replace(/[^\S\n]+/g, " ")
      .split("\n")
      .map((line) => line.trim())
      .join("\n")
      .replace(/\n{3,}/g, PARAGRAPH_SEP)
      .trim()
  );
}

/**
 * Cuts `word` into pieces of at most `maxChars` UTF-16 units, between code
 * points, so a surrogate pair (emoji, rare CJK) is never split.
 */
function cutWord(word: string, maxChars: number): string[] {
  const pieces: string[] = [];
  let current = "";
  for (const codePoint of Array.from(word)) {
    if (current.length + codePoint.length > maxChars) {
      pieces.push(current);
      current = "";
    }
    current += codePoint;
  }
  if (current) pieces.push(current);
  return pieces;
}

/**
 * Splits a too-long sentence at word boundaries; a too-long word is cut. The
 * pieces of a cut word join with no separator, everything else with a space.
 */
function splitWords(sentence: string, maxChars: number): Unit[] {
  const pieces: Unit[] = [];
  let current = "";
  for (const word of sentence.split(/\s+/)) {
    if (!word) continue;
    if (word.length > maxChars) {
      if (current) pieces.push({ text: current, sep: SENTENCE_SEP });
      current = "";
      cutWord(word, maxChars).forEach((text, index) =>
        pieces.push({ text, sep: index === 0 ? SENTENCE_SEP : "" }),
      );
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) pieces.push({ text: current, sep: SENTENCE_SEP });
      current = word;
    }
  }
  if (current) pieces.push({ text: current, sep: SENTENCE_SEP });
  return pieces;
}

/** Paragraphs, then sentences, then words: every unit is at most maxChars. */
function toUnits(text: string, maxChars: number): Unit[] {
  const units: Unit[] = [];
  for (const paragraph of text.split(/\n{2,}/)) {
    if (!paragraph) continue;
    if (paragraph.length <= maxChars) {
      units.push({ text: paragraph, sep: PARAGRAPH_SEP });
      continue;
    }
    let first = true;
    // Sentences end at . ! ? … followed by whitespace, or at a CJK 。！？
    // with or without it. split() returns the captured whitespace between
    // sentences (undefined where a CJK terminator had none), so the units are
    // joined back with a space only where there was one.
    const parts = paragraph.split(SENTENCE_BREAK);
    for (let i = 0; i < parts.length; i += 2) {
      const sentence = parts[i];
      if (!sentence) continue;
      const sep = i === 0 || parts[i - 1] ? SENTENCE_SEP : "";
      const pieces =
        sentence.length <= maxChars
          ? [{ text: sentence, sep }]
          : splitWords(sentence, maxChars);
      pieces.forEach((piece, index) => {
        units.push({
          text: piece.text,
          sep: first ? PARAGRAPH_SEP : index === 0 ? sep : piece.sep,
        });
        first = false;
      });
    }
  }
  return units;
}

/**
 * The end of `text`, at most `limit` characters, starting at a word boundary
 * when there is one; text without whitespace (CJK) is cut between code
 * points instead.
 */
function tail(text: string, limit: number): string {
  if (limit <= 0) return "";
  if (text.length <= limit) return text;
  let slice = text.slice(text.length - limit);
  // Starts exactly at a word boundary already.
  if (/\s/.test(text[text.length - limit - 1] ?? "")) return slice.trimStart();
  const space = slice.search(/\s/);
  if (space !== -1) return slice.slice(space).trimStart();
  // Don't start on the low half of a surrogate pair.
  if (/^[\udc00-\udfff]/.test(slice)) slice = slice.slice(1);
  return slice;
}

/**
 * Greedy packing of paragraphs (split into sentences, then words, when one is
 * longer than `maxChars`) into chunks of at most `maxChars` characters, in
 * page order. Each chunk after the first starts with up to `overlapChars` of
 * the previous chunk's end, cut at a word boundary. Pages run on into each
 * other; empty pages and empty chunks are dropped.
 */
export function chunkText(
  pages: readonly string[],
  options: ChunkOptions = CHUNK_DEFAULTS,
): string[] {
  const { maxChars, overlapChars } = options;
  if (maxChars <= 0 || overlapChars < 0 || overlapChars >= maxChars) {
    throw new RangeError("chunkText: need 0 <= overlapChars < maxChars.");
  }
  const units = pages.flatMap((page) => toUnits(normaliseText(page), maxChars));

  const chunks: string[] = [];
  let current = "";
  for (const unit of units) {
    const candidate = current ? current + unit.sep + unit.text : unit.text;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }
    chunks.push(current);
    // Carry the end of the chunk over, as much of it as fits next to this unit.
    const room = maxChars - unit.text.length - unit.sep.length;
    const lead = tail(current, Math.min(room, overlapChars));
    current = lead ? lead + unit.sep + unit.text : unit.text;
  }
  if (current) chunks.push(current);
  return chunks.map((chunk) => chunk.trim()).filter((chunk) => chunk !== "");
}
