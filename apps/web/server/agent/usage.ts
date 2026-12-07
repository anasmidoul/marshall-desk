import type { LanguageModelUsage } from "ai";

/** Token counts for the timing log (numbers only). */
export type TokenUsage = {
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
};

export const NO_USAGE: TokenUsage = {
  input: 0,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
};

export function usageOf(usage: LanguageModelUsage | undefined): TokenUsage {
  if (!usage) return { ...NO_USAGE };
  return {
    input: usage.inputTokens ?? 0,
    output: usage.outputTokens ?? 0,
    reasoning: usage.outputTokenDetails?.reasoningTokens ?? 0,
    cacheRead: usage.inputTokenDetails?.cacheReadTokens ?? 0,
  };
}

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    reasoning: a.reasoning + b.reasoning,
    cacheRead: a.cacheRead + b.cacheRead,
  };
}
