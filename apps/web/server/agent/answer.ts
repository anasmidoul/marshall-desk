// Step 3 for an On-topic message with relevant chunks: a streamed answer
// grounded in them, or a call to the `handoff` tool.
import { type LanguageModel, streamText, tool } from "ai";
import { z } from "zod";

import { openAIOptions, type ReasoningEffort } from "./config";
import {
  ANSWER_INSTRUCTIONS,
  answerMessages,
  type Excerpt,
  HANDOFF_TOOL_DESCRIPTION,
  type HistoryTurn,
} from "./prompts";
import { NO_USAGE, type TokenUsage, usageOf } from "./usage";

export const handoffInputSchema = z.object({
  reason: z.string(),
  message: z.string(),
});

/**
 * Output token cap, reasoning included: room for a reasoning model to think
 * and still finish a concise answer. Hitting it means the text was cut off.
 */
export const ANSWER_MAX_OUTPUT_TOKENS = 4_000;

const tools = {
  // No `execute`: the call is returned to us and ends the generation.
  handoff: tool({
    description: HANDOFF_TOOL_DESCRIPTION,
    inputSchema: handoffInputSchema,
  }),
};

export type AnswerInput = {
  model: LanguageModel;
  effort: ReasoningEffort;
  /** Earlier turns, oldest first. */
  history: HistoryTurn[];
  /** The visitor message to answer. */
  message: string;
  excerpts: Excerpt[];
  abortSignal?: AbortSignal;
  /** Called with the full text so far after every text delta. */
  onText?: (text: string) => void;
  /** Total time limit for the call. */
  timeoutMs?: number;
  /** Time limit for the first chunk. */
  firstChunkTimeoutMs?: number;
  maxOutputTokens?: number;
};

export type AnswerResult =
  /** A complete answer. */
  | { outcome: "answer"; text: string; usage: TokenUsage }
  /**
   * The model handed off. `text` is anything it wrote before the call
   * (normally empty); `message` is its notice to the visitor, if usable.
   */
  | {
      outcome: "handoff";
      text: string;
      message: string | null;
      reason: string | null;
      usage: TokenUsage;
    }
  /** The model wrote nothing and didn't call handoff. */
  | { outcome: "empty"; usage: TokenUsage }
  /**
   * The call failed, timed out, was aborted or hit the output token cap
   * (error "MaxOutputTokens"); `text` is the partial text, never saved.
   */
  | {
      outcome: "failed";
      text: string;
      error: string;
      aborted: boolean;
      usage: TokenUsage;
    };

/**
 * Streams an answer. Never throws: errors and aborts arrive as stream parts
 * (AI SDK 7) and come back as `failed`.
 */
export async function answer(input: AnswerInput): Promise<AnswerResult> {
  let text = "";
  let handoff: { message: string | null; reason: string | null } | null = null;
  let error: string | null = null;
  let aborted = false;
  let usage: TokenUsage = { ...NO_USAGE };
  let truncated = false;
  /** The stream's `finish` part arrived: the answer is complete. */
  let finished = false;

  try {
    const result = streamText({
      model: input.model,
      instructions: ANSWER_INSTRUCTIONS,
      messages: answerMessages({
        history: input.history,
        message: input.message,
        excerpts: input.excerpts,
      }),
      tools,
      toolChoice: "auto",
      abortSignal: input.abortSignal,
      timeout: {
        totalMs: input.timeoutMs ?? 40_000,
        firstChunkMs: input.firstChunkTimeoutMs ?? 20_000,
      },
      maxOutputTokens: input.maxOutputTokens ?? ANSWER_MAX_OUTPUT_TOKENS,
      maxRetries: 1,
      providerOptions: openAIOptions(input.effort),
      // Errors are handled from the stream; log only the name, never content.
      onError: ({ error: cause }) => {
        const name = cause instanceof Error ? cause.name : "unknown";
        console.error(`[agent] answer stream error: ${name}`);
      },
    });

    for await (const part of result.stream) {
      switch (part.type) {
        case "text-delta":
          if (handoff || !part.text) break;
          text += part.text;
          input.onText?.(text);
          break;
        case "tool-call":
          if (part.toolName === "handoff") {
            const parsed = handoffInputSchema.safeParse(part.input);
            handoff = {
              message: parsed.success
                ? parsed.data.message.trim() || null
                : null,
              reason: parsed.success ? parsed.data.reason : null,
            };
          }
          break;
        case "error":
          error ??=
            part.error instanceof Error ? part.error.name : "StreamError";
          break;
        case "abort":
          aborted = true;
          break;
        case "finish":
          finished = true;
          usage = usageOf(part.totalUsage);
          truncated = part.finishReason === "length";
          break;
      }
    }
  } catch (caught) {
    error ??= caught instanceof Error ? caught.name : "unknown";
  }

  // An abort (Takeover, deadline) that lands after the stream finished
  // doesn't undo a complete answer; the pipeline re-checks before saving.
  if (input.abortSignal?.aborted && !finished) aborted = true;
  // Cut off at the token cap: an incomplete answer is a failure, unless the
  // model had already called handoff.
  if (truncated && !handoff) error ??= "MaxOutputTokens";
  if (error !== null || aborted) {
    return {
      outcome: "failed",
      text,
      error: error ?? "AbortError",
      aborted,
      usage,
    };
  }
  if (handoff) {
    return {
      outcome: "handoff",
      text: text.trim() ? text : "",
      ...handoff,
      usage,
    };
  }
  if (!text.trim()) return { outcome: "empty", usage };
  return { outcome: "answer", text, usage };
}
