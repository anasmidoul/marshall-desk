// Step 1 of the pipeline: the Message class of the visitor's message, with
// the classifier's reply (small talk, Decline, or a Handoff notice).
import { generateText, type LanguageModel, Output } from "ai";
import { z } from "zod";

import { openAIOptions, type ReasoningEffort } from "./config";
import {
  CLASSIFIER_INSTRUCTIONS,
  classifierMessages,
  type HistoryTurn,
} from "./prompts";
import { type TokenUsage, usageOf } from "./usage";

/** Strict JSON schema for OpenAI: flat, every field required. */
export const classifierSchema = z.object({
  messageClass: z.enum([
    "on_topic",
    "small_talk",
    "off_topic",
    "human_request",
  ]),
  certain: z.boolean(),
  reply: z.string(),
});
export type ClassifierOutput = z.infer<typeof classifierSchema>;

/** What the pipeline does with the message, after the fallback rule. */
export type Classification =
  /** Reply with `reply` (saved with this class); no retrieval. */
  | { messageClass: "small_talk" | "off_topic"; reply: string }
  /** Retrieve and answer; `handoffNotice` is used only if it ends in a Handoff. */
  | { messageClass: "on_topic"; handoffNotice: string | null }
  /** Handoff straight away. */
  | { messageClass: "human_request"; handoffNotice: string | null };

/**
 * The fallback rule (ADR 0008), enforced here rather than trusted to the
 * prompt: Off-topic (a Decline) and Small talk only when the classifier is
 * certain AND wrote a reply; anything else is On-topic. A failed call
 * (`null`) is On-topic with no notice. A request for a human is a Handoff.
 */
export function applyFallbackRule(
  output: ClassifierOutput | null,
): Classification {
  if (!output) return { messageClass: "on_topic", handoffNotice: null };
  const reply = output.reply.trim();
  switch (output.messageClass) {
    case "small_talk":
    case "off_topic":
      if (output.certain === true && reply !== "") {
        return { messageClass: output.messageClass, reply };
      }
      // An uncertain or replyless Decline/small talk is treated as a
      // question; its reply isn't a Handoff notice, so none is kept.
      return { messageClass: "on_topic", handoffNotice: null };
    case "human_request":
      return { messageClass: "human_request", handoffNotice: reply || null };
    case "on_topic":
      return { messageClass: "on_topic", handoffNotice: reply || null };
    default:
      return { messageClass: "on_topic", handoffNotice: null };
  }
}

export type ClassifyInput = {
  model: LanguageModel;
  effort: ReasoningEffort;
  workspaceName: string;
  agentName: string;
  /** Earlier turns, oldest first (the last few are enough). */
  history: HistoryTurn[];
  /** The visitor message to classify. */
  message: string;
  abortSignal?: AbortSignal;
  /** Gives up after this long (then the message is On-topic). */
  timeoutMs?: number;
};

export type ClassifyResult = {
  classification: Classification;
  /** The model's raw output, or null when the call failed. */
  output: ClassifierOutput | null;
  /** The error's name when the call failed (never its message). */
  error: string | null;
  usage: TokenUsage;
};

/**
 * Output token cap for the classifier (reasoning included): its JSON is a
 * class, a flag and one or two sentences.
 */
export const CLASSIFIER_MAX_OUTPUT_TOKENS = 1_000;

/** How many of the latest history turns the classifier sees. */
const CLASSIFIER_HISTORY_TURNS = 6;

/** Classifies a visitor message. Never throws: any failure is On-topic. */
export async function classify(input: ClassifyInput): Promise<ClassifyResult> {
  const signals = [AbortSignal.timeout(input.timeoutMs ?? 6_000)];
  if (input.abortSignal) signals.push(input.abortSignal);
  try {
    const result = await generateText({
      model: input.model,
      instructions: CLASSIFIER_INSTRUCTIONS,
      messages: classifierMessages({
        workspaceName: input.workspaceName,
        agentName: input.agentName,
        history: input.history.slice(-CLASSIFIER_HISTORY_TURNS),
        message: input.message,
      }),
      output: Output.object({ schema: classifierSchema }),
      abortSignal: AbortSignal.any(signals),
      maxOutputTokens: CLASSIFIER_MAX_OUTPUT_TOKENS,
      maxRetries: 1,
      providerOptions: openAIOptions(input.effort),
    });
    const output = classifierSchema.parse(result.output);
    return {
      classification: applyFallbackRule(output),
      output,
      error: null,
      usage: usageOf(result.usage),
    };
  } catch (error) {
    return {
      classification: applyFallbackRule(null),
      output: null,
      error: error instanceof Error ? error.name : "unknown",
      usage: usageOf(undefined),
    };
  }
}
