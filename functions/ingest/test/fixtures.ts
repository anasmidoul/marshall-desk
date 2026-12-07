// Test fixtures: hand-built PDFs, deterministic embeddings, in-memory storage
// and a recording publisher.
import { createHash } from "node:crypto";

import {
  EMBEDDING_DIMENSIONS,
  type RealtimePublisher,
} from "@marshal-desk/shared";

import type { IngestDeps } from "../src/ingest";

/**
 * A minimal valid one-page PDF with a correct xref table. `content` is the
 * page's content stream: empty (or drawing only) gives a page with no text.
 */
export function buildPdf(content: string): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

/** A valid PDF with `pages` pages, each saying "Page n." */
export function buildMultiPagePdf(pages: number): Uint8Array {
  const pageIds = Array.from({ length: pages }, (_, i) => 4 + i * 2);
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (let i = 0; i < pages; i++) {
    const content = `BT /F1 12 Tf 20 250 Td (Page ${i + 1}.) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );
  }
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

/** A page that only draws a filled rectangle: what a scan looks like to text extraction. */
export const BLANK_PDF = buildPdf("0.5 g 20 20 260 260 re f");
export const TEXT_PDF = buildPdf(
  "BT /F1 12 Tf 20 250 Td (Refunds are issued within 14 days.) Tj ET",
);
export const CORRUPT_PDF = new TextEncoder().encode(
  "%PDF-1.7\nthis is not really a pdf at all\n%%EOF",
);

/** A deterministic unit-ish vector per text. */
export function fakeVector(text: string): number[] {
  const vector: number[] = [];
  let seed = createHash("sha256").update(text).digest();
  while (vector.length < EMBEDDING_DIMENSIONS) {
    for (const byte of seed) {
      if (vector.length === EMBEDDING_DIMENSIONS) break;
      vector.push(byte / 255 - 0.5);
    }
    seed = createHash("sha256").update(seed).digest();
  }
  return vector;
}

type Storage = IngestDeps["storage"];

export class FakeStorage implements Storage {
  objects = new Map<string, Uint8Array>();
  calls: Array<["get" | "head", string]> = [];
  put(key: string, content: string | Uint8Array) {
    this.objects.set(
      key,
      typeof content === "string" ? new TextEncoder().encode(content) : content,
    );
  }
  async get(key: string) {
    this.calls.push(["get", key]);
    return this.objects.get(key) ?? null;
  }
  async head(key: string) {
    this.calls.push(["head", key]);
    return this.objects.has(key);
  }
}

export type FakeEmbedder = IngestDeps["embed"] & { calls: number };

export function fakeEmbedder(
  options: { fail?: boolean; delayMs?: number } = {},
): FakeEmbedder {
  const embed = async (values: string[]) => {
    embed.calls++;
    if (options.delayMs) {
      await new Promise((resolve) => setTimeout(resolve, options.delayMs));
    }
    if (options.fail) throw new Error("OpenAI is down");
    return values.map(fakeVector);
  };
  embed.calls = 0;
  return embed;
}

export type RecordedEvent = {
  party: string;
  room: string;
  event: Record<string, unknown>;
};

export function recordingPublisher(): RealtimePublisher & {
  events: RecordedEvent[];
} {
  const events: RecordedEvent[] = [];
  return {
    events,
    async publish(party, room, event) {
      events.push({ party, room, event: { ...event } });
    },
  };
}
