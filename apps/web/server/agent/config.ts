// The agent's chat model settings, in one place (ADR 0008). Each has an env
// override and is read on use, not at module load, so `next build` works
// without any of them. The embedding model and its width are shared with the
// ingestion function and live in @marshal-desk/shared (EMBEDDING_MODEL,
// EMBEDDING_DIMENSIONS).

/** Reasoning efforts the OpenAI Responses API accepts. */
export const REASONING_EFFORTS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

/** OpenAI shuts these down on 2026-12-11 (ADR 0008). */
const BANNED_MODELS = new Set(["gpt-5-nano", "gpt-5-mini"]);

export type AgentConfig = {
  classifierModel: string;
  classifierEffort: ReasoningEffort;
  answerModel: string;
  answerEffort: ReasoningEffort;
  /** Chunks below this cosine similarity are never given to the answer model. */
  similarityThreshold: number;
  /** How many chunks retrieval keeps at most. */
  topK: number;
};

export const AGENT_DEFAULTS: AgentConfig = {
  classifierModel: "gpt-6-luna",
  classifierEffort: "none",
  answerModel: "gpt-6.1-terra",
  answerEffort: "low",
  // Set by the evaluation (docs/eval/): text-embedding-3-small scores relevant
  // chunks as low as ~0.25, and the answer model's handoff tool, not the
  // threshold, catches unanswerable questions (they score up to ~0.46).
  similarityThreshold: 0.2,
  topK: 5,
};

export class AgentConfigError extends Error {
  constructor(message: string) {
    super(`Agent configuration: ${message}`);
    this.name = "AgentConfigError";
  }
}

function model(name: string, value: string | undefined, fallback: string) {
  const id = value?.trim() || fallback;
  if (BANNED_MODELS.has(id)) {
    throw new AgentConfigError(`${name}=${id} is not allowed (shut down).`);
  }
  return id;
}

function effort(
  name: string,
  value: string | undefined,
  fallback: ReasoningEffort,
): ReasoningEffort {
  const raw = value?.trim();
  if (!raw) return fallback;
  if (!(REASONING_EFFORTS as readonly string[]).includes(raw)) {
    throw new AgentConfigError(
      `${name} must be one of ${REASONING_EFFORTS.join(", ")}.`,
    );
  }
  return raw as ReasoningEffort;
}

function threshold(value: string | undefined, fallback: number): number {
  const raw = value?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < -1 || parsed > 1) {
    throw new AgentConfigError(
      "AGENT_SIMILARITY_THRESHOLD must be a number between -1 and 1.",
    );
  }
  return parsed;
}

/** Reads the settings from `env` (the process environment by default). Throws on a banned model or a bad value. */
export function readAgentConfig(
  env: Record<string, string | undefined> = process.env,
): AgentConfig {
  return {
    classifierModel: model(
      "AGENT_CLASSIFIER_MODEL",
      env["AGENT_CLASSIFIER_MODEL"],
      AGENT_DEFAULTS.classifierModel,
    ),
    classifierEffort: effort(
      "AGENT_CLASSIFIER_EFFORT",
      env["AGENT_CLASSIFIER_EFFORT"],
      AGENT_DEFAULTS.classifierEffort,
    ),
    answerModel: model(
      "AGENT_ANSWER_MODEL",
      env["AGENT_ANSWER_MODEL"],
      AGENT_DEFAULTS.answerModel,
    ),
    answerEffort: effort(
      "AGENT_ANSWER_EFFORT",
      env["AGENT_ANSWER_EFFORT"],
      AGENT_DEFAULTS.answerEffort,
    ),
    similarityThreshold: threshold(
      env["AGENT_SIMILARITY_THRESHOLD"],
      AGENT_DEFAULTS.similarityThreshold,
    ),
    topK: AGENT_DEFAULTS.topK,
  };
}

/**
 * OpenAI Responses API options for one call. Effort is always explicit
 * (GPT-6 defaults to medium, which adds seconds); `reasoningSummary: null`
 * stops the SDK from asking for summaries; nothing is stored at OpenAI.
 */
export function openAIOptions(reasoningEffort: ReasoningEffort) {
  return {
    openai: {
      reasoningEffort,
      reasoningSummary: null,
      store: false,
      parallelToolCalls: false,
    },
  };
}
