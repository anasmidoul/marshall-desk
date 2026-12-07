// Step 2 for an On-topic message: embed it and find the closest chunks of the
// workspace's knowledge base.
import type { ChunkMatch, ChunkVectors } from "@marshal-desk/db";
import { embed, type EmbeddingModel } from "ai";

import type { HistoryTurn } from "./prompts";

/** At most this many visitor messages go into the retrieval query. */
export const RETRIEVAL_QUERY_MESSAGES = 3;
/** Earlier messages are added only while the query stays this short. */
export const RETRIEVAL_QUERY_CHARS = 1_000;

/**
 * The text to embed for retrieval: the visitor's messages since the last
 * agent or owner reply (or Hand back), oldest first, ending with `message`,
 * so a follow-up like "for digital products?" carries its question. At most
 * RETRIEVAL_QUERY_MESSAGES messages; earlier ones are added only while the
 * whole stays within RETRIEVAL_QUERY_CHARS. `message` is always kept whole.
 */
export function retrievalQuery(
  history: HistoryTurn[],
  message: string,
  limits: { messages?: number; chars?: number } = {},
): string {
  const maxMessages = limits.messages ?? RETRIEVAL_QUERY_MESSAGES;
  const maxChars = limits.chars ?? RETRIEVAL_QUERY_CHARS;
  const parts = [message.trim()];
  let chars = parts[0]!.length;
  for (let index = history.length - 1; index >= 0; index--) {
    if (parts.length >= maxMessages) break;
    const turn = history[index]!;
    if (turn.kind !== "visitor") break;
    const text = turn.text.trim();
    if (!text) continue;
    if (chars + 1 + text.length > maxChars) break;
    parts.unshift(text);
    chars += 1 + text.length;
  }
  return parts.join("\n");
}

export type RetrieveInput = {
  embeddingModel: EmbeddingModel;
  /** The workspace-bound search (`db.chunks.search`), so only this workspace's chunks are seen. */
  search: ChunkVectors["search"];
  query: string;
  threshold: number;
  topK: number;
  abortSignal?: AbortSignal;
  /** Gives up embedding after this long. */
  embedTimeoutMs?: number;
  now?: () => number;
};

export type RetrieveResult = {
  /** The chunks at or above the threshold, closest first. */
  chunks: ChunkMatch[];
  /** Similarities of the closest `topK` chunks, kept or not (for the log). */
  scores: number[];
  embedMs: number;
  searchMs: number;
};

/**
 * Embeds `query` and returns the closest chunks at or above `threshold`.
 * The search itself runs without a floor so the log shows the scores just
 * below the threshold too (useful to tune it). Throws on embedding or
 * search failure; the pipeline turns that into a Handoff.
 */
export async function retrieve(input: RetrieveInput): Promise<RetrieveResult> {
  const now = input.now ?? Date.now;
  const signals = [AbortSignal.timeout(input.embedTimeoutMs ?? 5_000)];
  if (input.abortSignal) signals.push(input.abortSignal);

  const embedStart = now();
  const { embedding } = await embed({
    model: input.embeddingModel,
    value: input.query,
    abortSignal: AbortSignal.any(signals),
    maxRetries: 1,
  });
  const embedMs = now() - embedStart;

  const searchStart = now();
  const matches = await input.search({
    embedding,
    // Cosine similarity is never below -1: no floor.
    minSimilarity: -1,
    limit: input.topK,
  });
  const searchMs = now() - searchStart;

  return {
    chunks: matches.filter((match) => match.similarity >= input.threshold),
    scores: matches.map((match) => Math.round(match.similarity * 1000) / 1000),
    embedMs,
    searchMs,
  };
}
