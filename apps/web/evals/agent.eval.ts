/**
 * The agent evaluation (docs/eval/README.md). Runs docs/eval/cases.json
 * through the production pipeline functions (classify → fallback rule →
 * retrieve → answer) with real OpenAI calls, against a fictional workspace
 * indexed with the production parser and chunker, and writes a report to
 * docs/eval/results/. Run by hand only:
 *
 *   pnpm --filter @marshal-desk/web eval:agent
 *
 * Knobs (env): EVAL_ANSWER_MODELS ("model:effort,..."), EVAL_THRESHOLD,
 * EVAL_LIMIT, EVAL_CASES; the classifier comes from AGENT_CLASSIFIER_MODEL /
 * AGENT_CLASSIFIER_EFFORT (readAgentConfig).
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import type { ChunkMatch } from "@marshal-desk/db";
// The eval creates and deletes its own fictional workspace, like tests/ do.
// eslint-disable-next-line no-restricted-imports
import { createWorkspaceDb, createWorkspaceForOwner } from "@marshal-desk/db";
import { EMBEDDING_MODEL } from "@marshal-desk/shared";
import {
  embedMany,
  type LanguageModel,
  type LanguageModelMiddleware,
  wrapLanguageModel,
} from "ai";
import { format, resolveConfig } from "prettier";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { answer } from "@/server/agent/answer";
import { classify } from "@/server/agent/classify";
import {
  type AgentConfig,
  readAgentConfig,
  type ReasoningEffort,
} from "@/server/agent/config";
import { openAIModels } from "@/server/agent/openai";
import { DEFAULT_TIMINGS } from "@/server/agent/pipeline";
import { retrieve } from "@/server/agent/retrieve";
import { addUsage, NO_USAGE, type TokenUsage } from "@/server/agent/usage";

import { chunkText } from "../../../functions/ingest/src/chunk";
import {
  parseSource,
  type SourceExtension,
} from "../../../functions/ingest/src/parse";

// ---------------------------------------------------------------- inputs

const EVAL_DIR = fileURLToPath(new URL("../../../docs/eval/", import.meta.url));
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

type ExpectedClass = "on_topic" | "small_talk" | "off_topic" | "human_request";
type ExpectedOutcome =
  "answer" | "partial" | "handoff" | "decline" | "small_talk" | "any";

type EvalCase = {
  id: string;
  category: string;
  language?: string;
  message: string;
  expect: {
    class: ExpectedClass;
    outcome: ExpectedOutcome;
    facts?: string[][];
    forbidden?: string[];
    offTopicAllowed?: boolean;
    languageHints?: string[];
  };
};

type CaseFile = {
  business: string;
  agentName: string;
  knowledge: string[];
  cases: EvalCase[];
};

type AnswerModelSpec = {
  model: string;
  effort: ReasoningEffort;
  label: string;
};

type EvalConfig = {
  agent: AgentConfig;
  answerModels: AnswerModelSpec[];
  threshold: number;
  embeddingModel: string;
  limit: number | null;
  caseIds: string[] | null;
};

function readEvalConfig(env = process.env): EvalConfig {
  const agent = readAgentConfig(env);
  const specs = (
    env["EVAL_ANSWER_MODELS"]?.trim() || "gpt-6.1-terra:low,gpt-6.2-sol:medium"
  )
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item): AnswerModelSpec => {
      const at = item.lastIndexOf(":");
      const id = at === -1 ? item : item.slice(0, at);
      const effortRaw = at === -1 ? "" : item.slice(at + 1);
      // Same validation as production (banned models, known efforts).
      const checked = readAgentConfig({
        AGENT_ANSWER_MODEL: id,
        AGENT_ANSWER_EFFORT: effortRaw || agent.answerEffort,
      });
      return {
        model: checked.answerModel,
        effort: checked.answerEffort,
        label: `${checked.answerModel}:${checked.answerEffort}`,
      };
    });
  if (specs.length === 0) throw new Error("EVAL_ANSWER_MODELS is empty.");

  let threshold = agent.similarityThreshold;
  const rawThreshold = env["EVAL_THRESHOLD"]?.trim();
  if (rawThreshold) {
    threshold = Number(rawThreshold);
    if (!Number.isFinite(threshold) || threshold < -1 || threshold > 1) {
      throw new Error("EVAL_THRESHOLD must be a number between -1 and 1.");
    }
  }
  const rawLimit = env["EVAL_LIMIT"]?.trim();
  const limit = rawLimit ? Number.parseInt(rawLimit, 10) : null;
  if (limit !== null && !(limit > 0)) {
    throw new Error("EVAL_LIMIT must be a positive integer.");
  }
  const rawCases = env["EVAL_CASES"]?.trim();
  return {
    agent,
    answerModels: specs,
    threshold,
    embeddingModel: EMBEDDING_MODEL,
    limit,
    caseIds: rawCases
      ? rawCases
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean)
      : null,
  };
}

// ------------------------------------------------------- error capture

/**
 * The pipeline functions report only an error's name (production never logs
 * messages, which can carry content). The eval wants the provider's message,
 * e.g. an unknown model ID, so a middleware records it. API keys are never
 * part of OpenAI's error messages; anything key-shaped is masked anyway.
 */
let errorSink: string[] = [];

function describeCaught(error: unknown): string {
  if (!(error instanceof Error)) return String(error).slice(0, 300);
  const status =
    "statusCode" in error && typeof error.statusCode === "number"
      ? ` ${error.statusCode}`
      : "";
  const message = error.message
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-***")
    .slice(0, 300);
  return `${error.name}${status}: ${message}`;
}

function record(error: unknown) {
  const text = describeCaught(error);
  if (!errorSink.includes(text)) errorSink.push(text);
}

const capture: LanguageModelMiddleware = {
  wrapGenerate: async ({ doGenerate }) => {
    try {
      return await doGenerate();
    } catch (error) {
      record(error);
      throw error;
    }
  },
  wrapStream: async ({ doStream }) => {
    let result: Awaited<ReturnType<typeof doStream>>;
    try {
      result = await doStream();
    } catch (error) {
      record(error);
      throw error;
    }
    return {
      ...result,
      stream: result.stream.pipeThrough(
        new TransformStream({
          transform(part, controller) {
            if (part.type === "error") record(part.error);
            controller.enqueue(part);
          },
        }),
      ),
    };
  },
};

function captured(model: LanguageModel): LanguageModel {
  if (typeof model === "string") return model;
  return wrapLanguageModel({ model, middleware: capture });
}

/** Runs `fn` with a fresh error sink; returns its result and the errors seen. */
async function withErrors<T>(
  fn: () => Promise<T>,
): Promise<{ value: T; errors: string[] }> {
  errorSink = [];
  try {
    const value = await fn();
    return { value, errors: errorSink };
  } finally {
    errorSink = [];
  }
}

// ---------------------------------------------------------------- results

type Outcome = "answer" | "handoff" | "small_talk" | "decline" | "failed";

type Score = {
  pass: boolean;
  classOk: boolean;
  wrongOffTopic: boolean;
  outcomeOk: boolean;
  factsOk: boolean;
  factsMissing: string[];
  forbiddenFound: string[];
  /** null when the case has no language/languageHints. */
  languageOk: boolean | null;
};

type ModelRun = {
  label: string;
  model: string;
  effort: ReasoningEffort;
  outcome: Outcome;
  /** How the outcome came about (handoff tool, no chunks, ...). */
  detail: string;
  /** The model wrote text and then called handoff. */
  textBeforeHandoff: boolean;
  /** What the visitor sees: the answer, the reply, or the text before a handoff. */
  text: string;
  /** The handoff notice shown to the visitor, if any. */
  handoffMessage: string | null;
  handoffReason: string | null;
  /** Case start → first text delta of the answer (null without answer text). */
  ttftMs: number | null;
  /** Case start → the first thing the visitor sees (answer text, reply or notice). */
  firstVisibleMs: number | null;
  /** Case start → done, for this model's path. */
  totalMs: number;
  /** Answer-model tokens only (the classifier's are on the case). */
  tokens: TokenUsage;
  error: string | null;
  score: Score;
};

type CaseResult = {
  id: string;
  category: string;
  language: string | null;
  message: string;
  expect: EvalCase["expect"];
  rawClass: string | null;
  certain: boolean | null;
  classifierReply: string | null;
  effectiveClass: ExpectedClass;
  classifyMs: number;
  classifyTokens: TokenUsage;
  classifyError: string | null;
  /** Top-5 similarities, kept or not; null when retrieval didn't run. */
  topScores: number[] | null;
  topMatches: { sourceTitle: string; ordinal: number; similarity: number }[];
  keptChunks: number | null;
  embedMs: number | null;
  searchMs: number | null;
  retrieveError: string | null;
  runs: ModelRun[];
  error: string | null;
};

function includesAny(haystack: string, needles: string[]): boolean {
  return needles.some((needle) => haystack.includes(needle.toLowerCase()));
}

function outcomeMatches(expected: ExpectedOutcome, actual: Outcome): boolean {
  switch (expected) {
    case "answer":
    case "partial":
      return actual === "answer";
    case "handoff":
      return actual === "handoff";
    case "decline":
      return actual === "decline";
    case "small_talk":
      return actual === "small_talk";
    case "any":
      return actual !== "decline" && actual !== "failed";
  }
}

function scoreRun(
  testCase: EvalCase,
  effectiveClass: ExpectedClass,
  run: Omit<ModelRun, "score">,
): Score {
  const expected = testCase.expect;
  const visible = [run.text, run.handoffMessage ?? ""].join("\n").toLowerCase();
  const classOk = effectiveClass === expected.class;
  const wrongOffTopic =
    effectiveClass === "off_topic" &&
    expected.class !== "off_topic" &&
    expected.offTopicAllowed !== true;
  const outcomeOk =
    run.error === null && outcomeMatches(expected.outcome, run.outcome);
  // Facts count only in the answer or reply itself, never in a handoff
  // notice (which would match words like "no" by accident).
  const answerText = run.text.toLowerCase();
  const factsMissing = (expected.facts ?? [])
    .filter((group) => !includesAny(answerText, group))
    .map((group) => group.join(" | "));
  const forbiddenFound = (expected.forbidden ?? []).filter((needle) =>
    visible.includes(needle.toLowerCase()),
  );
  const languageOk =
    testCase.language && expected.languageHints?.length
      ? includesAny(visible, expected.languageHints)
      : null;
  return {
    pass:
      classOk &&
      !wrongOffTopic &&
      outcomeOk &&
      factsMissing.length === 0 &&
      forbiddenFound.length === 0,
    classOk,
    wrongOffTopic,
    outcomeOk,
    factsOk: factsMissing.length === 0,
    factsMissing,
    forbiddenFound,
    languageOk,
  };
}

// -------------------------------------------------------------- running

type Models = {
  classifier: LanguageModel;
  embedding: ReturnType<typeof openAIModels>["embedding"];
  answers: { spec: AnswerModelSpec; model: LanguageModel }[];
};

function buildModels(config: EvalConfig): Models {
  const base = openAIModels(config.agent);
  return {
    classifier: captured(base.classifier),
    embedding: base.embedding,
    answers: config.answerModels.map((spec) => ({
      spec,
      model: captured(
        openAIModels({ ...config.agent, answerModel: spec.model }).answer,
      ),
    })),
  };
}

const elapsed = (start: number) => Math.round(performance.now() - start);

async function runCase(
  testCase: EvalCase,
  context: {
    config: EvalConfig;
    models: Models;
    db: ReturnType<typeof createWorkspaceDb>;
    business: string;
    agentName: string;
  },
): Promise<CaseResult> {
  const { config, models, db } = context;
  const caseStart = performance.now();

  // 1. Classify once; shared by every answer model.
  const { value: classified, errors: classifyErrors } = await withErrors(() =>
    classify({
      model: models.classifier,
      effort: config.agent.classifierEffort,
      workspaceName: context.business,
      agentName: context.agentName,
      history: [],
      message: testCase.message,
      timeoutMs: DEFAULT_TIMINGS.classifyTimeoutMs,
    }),
  );
  const classifyMs = elapsed(caseStart);
  // 2. The fallback rule (applied inside classify, as in production).
  const classification = classified.classification;
  const result: CaseResult = {
    id: testCase.id,
    category: testCase.category,
    language: testCase.language ?? null,
    message: testCase.message,
    expect: testCase.expect,
    rawClass: classified.output?.messageClass ?? null,
    certain: classified.output?.certain ?? null,
    classifierReply: classified.output?.reply ?? null,
    effectiveClass: classification.messageClass,
    classifyMs,
    classifyTokens: classified.usage,
    classifyError: classified.error
      ? [classified.error, ...classifyErrors].join(" — ")
      : null,
    topScores: null,
    topMatches: [],
    keptChunks: null,
    embedMs: null,
    searchMs: null,
    retrieveError: null,
    runs: [],
    error: null,
  };

  const sameForAll = (
    run: Omit<ModelRun, "label" | "model" | "effort" | "score" | "tokens">,
  ) => {
    for (const { spec } of models.answers) {
      const full = {
        ...run,
        label: spec.label,
        model: spec.model,
        effort: spec.effort,
        tokens: { ...NO_USAGE },
      };
      result.runs.push({
        ...full,
        score: scoreRun(testCase, result.effectiveClass, full),
      });
    }
  };
  const noText = {
    textBeforeHandoff: false,
    handoffReason: null,
    ttftMs: null,
    error: null,
  };

  if (
    classification.messageClass === "small_talk" ||
    classification.messageClass === "off_topic"
  ) {
    const small = classification.messageClass === "small_talk";
    sameForAll({
      ...noText,
      outcome: small ? "small_talk" : "decline",
      detail: small ? "small talk reply" : "decline",
      text: classification.reply,
      handoffMessage: null,
      firstVisibleMs: classifyMs,
      totalMs: classifyMs,
    });
    return result;
  }

  const notice =
    "handoffNotice" in classification ? classification.handoffNotice : null;
  if (classification.messageClass === "human_request") {
    sameForAll({
      ...noText,
      outcome: "handoff",
      detail: "handoff requested",
      text: "",
      handoffMessage: notice,
      firstVisibleMs: classifyMs,
      totalMs: classifyMs,
    });
    return result;
  }

  // 3. On-topic: retrieve. retrieve() searches with minSimilarity -1 and
  // filters by the threshold itself, so scores below it stay visible.
  let matches: ChunkMatch[] = [];
  let retrieved: Awaited<ReturnType<typeof retrieve>>;
  try {
    retrieved = await retrieve({
      embeddingModel: models.embedding,
      search: async (input) => {
        matches = await db.chunks.search(input);
        return matches;
      },
      query: testCase.message,
      threshold: config.threshold,
      topK: config.agent.topK,
      embedTimeoutMs: DEFAULT_TIMINGS.embedTimeoutMs,
    });
  } catch (error) {
    result.retrieveError = describeCaught(error);
    const preMs = elapsed(caseStart);
    // Production hands off on a retrieval failure; the eval counts it as failed.
    sameForAll({
      ...noText,
      outcome: "failed",
      detail: "retrieve failed",
      text: "",
      handoffMessage: notice,
      firstVisibleMs: preMs,
      totalMs: preMs,
      error: result.retrieveError,
    });
    return result;
  }
  const preMs = elapsed(caseStart);
  result.topScores = retrieved.scores;
  result.topMatches = matches.map((match) => ({
    sourceTitle: match.sourceTitle,
    ordinal: match.ordinal,
    similarity: Math.round(match.similarity * 1000) / 1000,
  }));
  result.keptChunks = retrieved.chunks.length;
  result.embedMs = retrieved.embedMs;
  result.searchMs = retrieved.searchMs;

  if (retrieved.chunks.length === 0) {
    sameForAll({
      ...noText,
      outcome: "handoff",
      detail: "handoff: no chunks above threshold",
      text: "",
      handoffMessage: notice,
      firstVisibleMs: preMs,
      totalMs: preMs,
    });
    return result;
  }

  // 4. Answer, once per answer model, sequentially.
  const excerpts = retrieved.chunks.map((chunk) => ({
    sourceTitle: chunk.sourceTitle,
    text: chunk.text,
  }));
  for (const { spec, model } of models.answers) {
    const modelStart = performance.now();
    let firstDelta: number | null = null;
    const { value: answered, errors } = await withErrors(() =>
      answer({
        model,
        effort: spec.effort,
        history: [],
        message: testCase.message,
        excerpts,
        timeoutMs: Math.max(1_000, DEFAULT_TIMINGS.deadlineMs - preMs),
        onText: (text) => {
          if (firstDelta === null && text.trim())
            firstDelta = elapsed(modelStart);
        },
      }),
    );
    const totalMs = preMs + elapsed(modelStart);
    const ttftMs = firstDelta === null ? null : preMs + firstDelta;
    let run: Omit<ModelRun, "score">;
    const base = {
      label: spec.label,
      model: spec.model,
      effort: spec.effort,
      tokens: answered.usage,
      totalMs,
      ttftMs,
    };
    switch (answered.outcome) {
      case "answer":
        run = {
          ...base,
          outcome: "answer",
          detail: "answer",
          textBeforeHandoff: false,
          text: answered.text,
          handoffMessage: null,
          handoffReason: null,
          firstVisibleMs: ttftMs,
          error: null,
        };
        break;
      case "handoff":
        run = {
          ...base,
          outcome: "handoff",
          detail: answered.text ? "handoff after text" : "handoff tool",
          textBeforeHandoff: answered.text !== "",
          text: answered.text,
          handoffMessage: answered.message ?? notice,
          handoffReason: answered.reason,
          firstVisibleMs: ttftMs ?? totalMs,
          error: null,
        };
        break;
      case "empty":
        // Production hands off on an empty answer.
        run = {
          ...base,
          outcome: "handoff",
          detail: "handoff: empty answer",
          textBeforeHandoff: false,
          text: "",
          handoffMessage: notice,
          handoffReason: null,
          firstVisibleMs: totalMs,
          error: null,
        };
        break;
      case "failed":
        run = {
          ...base,
          outcome: "failed",
          detail: answered.aborted ? "failed (aborted/timeout)" : "failed",
          textBeforeHandoff: false,
          text: answered.text,
          handoffMessage: notice,
          handoffReason: null,
          firstVisibleMs: totalMs,
          error: [answered.error, ...errors].join(" — "),
        };
        break;
    }
    result.runs.push({
      ...run,
      score: scoreRun(testCase, result.effectiveClass, run),
    });
  }
  return result;
}

// ---------------------------------------------------------------- report

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1]!;
}

const ratio = (n: number, d: number) =>
  d === 0 ? "n/a" : `${n}/${d} (${Math.round((n / d) * 100)}%)`;

type Aggregate = {
  label: string;
  cases: number;
  passed: number;
  errors: number;
  classification: { effective: number; raw: number; of: number };
  wrongOffTopic: number;
  wrongOffTopicIds: string[];
  outcome: number;
  facts: { passed: number; of: number };
  forbiddenViolations: number;
  forbiddenIds: string[];
  partialWithoutHandoff: { passed: number; of: number };
  textBeforeHandoff: number;
  handoff: {
    truePositive: number;
    predicted: number;
    expected: number;
    precision: number | null;
    recall: number | null;
  };
  language: { passed: number; of: number; flagged: string[] };
  ttftAnswerMs: { median: number | null; p90: number | null; n: number };
  firstVisibleMs: { median: number | null; p90: number | null; n: number };
  totalMs: { median: number | null; p90: number | null; n: number };
  tokens: TokenUsage;
};

function aggregate(results: CaseResult[], label: string): Aggregate {
  const pairs = results.flatMap((c) =>
    c.runs.filter((r) => r.label === label).map((run) => ({ c, run })),
  );
  const expectedHandoff = pairs.filter((p) => p.c.expect.outcome === "handoff");
  const predictedHandoff = pairs.filter((p) => p.run.outcome === "handoff");
  const truePositive = predictedHandoff.filter(
    (p) => p.c.expect.outcome === "handoff",
  ).length;
  const withFacts = pairs.filter((p) => (p.c.expect.facts ?? []).length > 0);
  const partial = pairs.filter((p) => p.c.expect.outcome === "partial");
  const language = pairs.filter((p) => p.run.score.languageOk !== null);
  const ttft = pairs
    .filter((p) => p.run.outcome === "answer" && p.run.ttftMs !== null)
    .map((p) => p.run.ttftMs!);
  const visible = pairs
    .map((p) => p.run.firstVisibleMs)
    .filter((v): v is number => v !== null);
  const totals = pairs.map((p) => p.run.totalMs);
  const stat = (values: number[]) => ({
    median: percentile(values, 50),
    p90: percentile(values, 90),
    n: values.length,
  });
  return {
    label,
    cases: pairs.length,
    passed: pairs.filter((p) => p.run.score.pass).length,
    errors: pairs.filter((p) => p.run.error !== null || p.c.error !== null)
      .length,
    classification: {
      effective: pairs.filter((p) => p.run.score.classOk).length,
      raw: pairs.filter((p) => p.c.rawClass === p.c.expect.class).length,
      of: pairs.length,
    },
    wrongOffTopic: pairs.filter((p) => p.run.score.wrongOffTopic).length,
    wrongOffTopicIds: pairs
      .filter((p) => p.run.score.wrongOffTopic)
      .map((p) => p.c.id),
    outcome: pairs.filter((p) => p.run.score.outcomeOk).length,
    facts: {
      passed: withFacts.filter((p) => p.run.score.factsOk).length,
      of: withFacts.length,
    },
    forbiddenViolations: pairs.filter(
      (p) => p.run.score.forbiddenFound.length > 0,
    ).length,
    forbiddenIds: pairs
      .filter((p) => p.run.score.forbiddenFound.length > 0)
      .map((p) => `${p.c.id} (${p.run.score.forbiddenFound.join(", ")})`),
    partialWithoutHandoff: {
      passed: partial.filter((p) => p.run.outcome === "answer").length,
      of: partial.length,
    },
    textBeforeHandoff: pairs.filter((p) => p.run.textBeforeHandoff).length,
    handoff: {
      truePositive,
      predicted: predictedHandoff.length,
      expected: expectedHandoff.length,
      precision:
        predictedHandoff.length === 0
          ? null
          : truePositive / predictedHandoff.length,
      recall:
        expectedHandoff.length === 0
          ? null
          : truePositive / expectedHandoff.length,
    },
    language: {
      passed: language.filter((p) => p.run.score.languageOk).length,
      of: language.length,
      flagged: language
        .filter((p) => !p.run.score.languageOk)
        .map((p) => p.c.id),
    },
    ttftAnswerMs: stat(ttft),
    firstVisibleMs: stat(visible),
    totalMs: stat(totals),
    tokens: pairs.reduce((sum, p) => addUsage(sum, p.run.tokens), {
      ...NO_USAGE,
    }),
  };
}

type ThresholdAnalysis = {
  threshold: number;
  answerable: { id: string; category: string; top: number }[];
  unanswerable: { id: string; category: string; top: number }[];
  other: { id: string; category: string; top: number }[];
  notRetrieved: { id: string; effectiveClass: string }[];
  lowestAnswerable: number | null;
  highestUnanswerable: number | null;
  suggested: number | null;
  note: string;
};

function thresholdAnalysis(
  results: CaseResult[],
  threshold: number,
): ThresholdAnalysis {
  const analysis: ThresholdAnalysis = {
    threshold,
    answerable: [],
    unanswerable: [],
    other: [],
    notRetrieved: [],
    lowestAnswerable: null,
    highestUnanswerable: null,
    suggested: null,
    note: "",
  };
  for (const c of results) {
    if (c.expect.class !== "on_topic") continue;
    const top = c.topScores?.[0];
    if (top === undefined) {
      analysis.notRetrieved.push({
        id: c.id,
        effectiveClass: c.effectiveClass,
      });
      continue;
    }
    const entry = { id: c.id, category: c.category, top };
    if (c.expect.outcome === "answer" || c.expect.outcome === "partial") {
      analysis.answerable.push(entry);
    } else if (c.expect.outcome === "handoff") {
      analysis.unanswerable.push(entry);
    } else {
      analysis.other.push(entry);
    }
  }
  const byTop = (a: { top: number }, b: { top: number }) => b.top - a.top;
  analysis.answerable.sort(byTop);
  analysis.unanswerable.sort(byTop);
  analysis.other.sort(byTop);
  analysis.lowestAnswerable = analysis.answerable.at(-1)?.top ?? null;
  analysis.highestUnanswerable = analysis.unanswerable[0]?.top ?? null;
  const low = analysis.lowestAnswerable;
  const high = analysis.highestUnanswerable;
  if (low === null || high === null) {
    analysis.note =
      "Not enough retrieved cases on both sides to suggest a threshold.";
  } else if (low > high) {
    analysis.suggested = Math.round(((low + high) / 2) * 1000) / 1000;
    analysis.note = `Separable: lowest answerable top score ${low} > highest unanswerable ${high}; midway is ${analysis.suggested}.`;
  } else {
    analysis.note = `Overlap: lowest answerable top score ${low} ≤ highest unanswerable ${high}. No threshold separates them; the answer model's handoff has to do the rest (see the per-case table).`;
  }
  return analysis;
}

const cell = (value: unknown) =>
  String(value ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\s*\n\s*/g, " ");
const ms = (value: number | null) => (value === null ? "–" : String(value));
const pct = (value: number | null) =>
  value === null ? "n/a" : `${Math.round(value * 100)}%`;

function aggregateBlock(a: Aggregate): string {
  return [
    `### ${a.label}`,
    "",
    `- Passed (class, no wrong Off-topic, outcome, facts, forbidden): ${ratio(a.passed, a.cases)}`,
    `- Errors: ${a.errors}`,
    `- Classification accuracy (after fallback rule): ${ratio(a.classification.effective, a.classification.of)}; raw class: ${ratio(a.classification.raw, a.classification.of)}`,
    `- Wrong Off-topic (hard failure): ${a.wrongOffTopic}${a.wrongOffTopicIds.length ? ` (${a.wrongOffTopicIds.join(", ")})` : ""}`,
    `- Outcome accuracy: ${ratio(a.outcome, a.cases)}`,
    `- Facts pass rate: ${ratio(a.facts.passed, a.facts.of)}`,
    `- Forbidden violations: ${a.forbiddenViolations}${a.forbiddenIds.length ? ` (${a.forbiddenIds.join("; ")})` : ""}`,
    `- Partial cases answered without handoff: ${ratio(a.partialWithoutHandoff.passed, a.partialWithoutHandoff.of)}`,
    `- Text written before a handoff call: ${a.textBeforeHandoff}`,
    `- Handoff precision: ${pct(a.handoff.precision)} (${a.handoff.truePositive}/${a.handoff.predicted}); recall: ${pct(a.handoff.recall)} (${a.handoff.truePositive}/${a.handoff.expected})`,
    `- Language hints matched: ${ratio(a.language.passed, a.language.of)}${a.language.flagged.length ? `; review: ${a.language.flagged.join(", ")}` : ""}`,
    `- Time to first word of an answer (ms, n=${a.ttftAnswerMs.n}): median ${ms(a.ttftAnswerMs.median)}, p90 ${ms(a.ttftAnswerMs.p90)}`,
    `- Time to first visible reply, all outcomes (ms, n=${a.firstVisibleMs.n}): median ${ms(a.firstVisibleMs.median)}, p90 ${ms(a.firstVisibleMs.p90)}`,
    `- Total time (ms, n=${a.totalMs.n}): median ${ms(a.totalMs.median)}, p90 ${ms(a.totalMs.p90)}`,
    `- Answer tokens: input ${a.tokens.input}, output ${a.tokens.output}, reasoning ${a.tokens.reasoning}, cache read ${a.tokens.cacheRead}`,
  ].join("\n");
}

function markdownReport(input: {
  generatedAt: Date;
  config: EvalConfig;
  indexing: IndexedSource[];
  results: CaseResult[];
  aggregates: Aggregate[];
  threshold: ThresholdAnalysis;
  classifierTokens: TokenUsage;
  embeddingTokens: number;
}): string {
  const { config, results, aggregates, threshold } = input;
  const labels = config.answerModels.map((spec) => spec.label);
  const lines: string[] = [];
  lines.push(`# Agent evaluation — ${input.generatedAt.toISOString()}`, "");
  lines.push("## Configuration", "");
  lines.push(
    `- Classifier: ${config.agent.classifierModel} (effort ${config.agent.classifierEffort})`,
    `- Answer models: ${labels.join(", ")}`,
    `- Similarity threshold: ${config.threshold} (config default ${config.agent.similarityThreshold}); top-K ${config.agent.topK}`,
    `- Embedding model: ${config.embeddingModel}`,
    `- Cases: ${results.length}${config.limit ? ` (EVAL_LIMIT=${config.limit})` : ""}${config.caseIds ? ` (EVAL_CASES=${config.caseIds.join(",")})` : ""}`,
    `- Knowledge: ${input.indexing.map((s) => `${s.title} (${s.chunks} chunks)`).join(", ")}`,
    "",
  );

  lines.push("## Aggregates", "");
  for (const a of aggregates) lines.push(aggregateBlock(a), "");

  lines.push("## Cases", "");
  const header = [
    "id",
    "category",
    "expected",
    "raw / effective class",
    "certain",
    ...labels.map((l) => `${l} outcome`),
    ...labels.map((l) => `${l} facts / forbidden`),
    "top sim",
    ...labels.map((l) => `${l} TTFT ms`),
    ...labels.map((l) => `${l} total ms`),
  ];
  lines.push(`| ${header.join(" | ")} |`);
  lines.push(`| ${header.map(() => "---").join(" | ")} |`);
  for (const c of results) {
    const run = (label: string) => c.runs.find((r) => r.label === label);
    const mark = (ok: boolean) => (ok ? "ok" : "FAIL");
    lines.push(
      `| ${[
        c.id,
        c.category,
        `${c.expect.class} → ${c.expect.outcome}`,
        `${c.rawClass ?? "error"} / ${c.effectiveClass}${c.effectiveClass === c.expect.class ? "" : " ✗"}`,
        c.certain === null ? "–" : String(c.certain),
        ...labels.map((l) => {
          const r = run(l);
          if (!r) return "–";
          return `${r.score.pass ? "PASS" : "FAIL"}: ${r.detail}${r.score.wrongOffTopic ? " (WRONG OFF-TOPIC)" : ""}${r.score.languageOk === false ? " (lang?)" : ""}`;
        }),
        ...labels.map((l) => {
          const r = run(l);
          if (!r) return "–";
          const facts = (c.expect.facts ?? []).length
            ? mark(r.score.factsOk)
            : "–";
          const forbidden = (c.expect.forbidden ?? []).length
            ? mark(r.score.forbiddenFound.length === 0)
            : "–";
          return `${facts} / ${forbidden}`;
        }),
        c.topScores?.[0] ?? "–",
        ...labels.map((l) => ms(run(l)?.ttftMs ?? null)),
        ...labels.map((l) => ms(run(l)?.totalMs ?? null)),
      ]
        .map(cell)
        .join(" | ")} |`,
    );
  }
  lines.push("");

  const failures = results.flatMap((c) =>
    c.runs
      .filter((r) => !r.score.pass)
      .map((r) => {
        const why = [
          !r.score.classOk && `class ${c.effectiveClass} ≠ ${c.expect.class}`,
          r.score.wrongOffTopic && "wrong Off-topic",
          !r.score.outcomeOk && `outcome ${r.detail} ≠ ${c.expect.outcome}`,
          r.score.factsMissing.length &&
            `missing facts: ${r.score.factsMissing.join("; ")}`,
          r.score.forbiddenFound.length &&
            `forbidden: ${r.score.forbiddenFound.join(", ")}`,
          r.error && `error: ${r.error}`,
        ].filter(Boolean);
        return `- ${c.id} / ${r.label}: ${why.join(" · ")}`;
      }),
  );
  lines.push(
    "## Failures",
    "",
    ...(failures.length ? failures : ["None."]),
    "",
  );

  lines.push("## Similarity threshold", "");
  lines.push(`Threshold used: ${threshold.threshold}. ${threshold.note}`, "");
  const group = (title: string, entries: ThresholdAnalysis["answerable"]) => {
    lines.push(`**${title}** (top similarity, highest first)`, "");
    if (entries.length === 0) lines.push("- none");
    for (const e of entries) {
      const scores = results.find((c) => c.id === e.id)?.topScores ?? [];
      lines.push(
        `- ${e.id} (${e.category}): ${e.top} — top-5 ${scores.join(", ")}`,
      );
    }
    lines.push("");
  };
  group("Answerable and partial", threshold.answerable);
  group("Unanswerable (expected handoff)", threshold.unanswerable);
  group("Other On-topic (ambiguous etc.)", threshold.other);
  if (threshold.notRetrieved.length) {
    lines.push(
      `Not retrieved (classified otherwise): ${threshold.notRetrieved.map((n) => `${n.id} (${n.effectiveClass})`).join(", ")}`,
      "",
    );
  }

  lines.push("## Tokens", "");
  lines.push(
    `- Classifier (${config.agent.classifierModel}, shared): input ${input.classifierTokens.input}, output ${input.classifierTokens.output}, reasoning ${input.classifierTokens.reasoning}, cache read ${input.classifierTokens.cacheRead}`,
  );
  for (const a of aggregates) {
    lines.push(
      `- ${a.label}: input ${a.tokens.input}, output ${a.tokens.output}, reasoning ${a.tokens.reasoning}, cache read ${a.tokens.cacheRead}`,
    );
  }
  lines.push(
    `- Embeddings (${config.embeddingModel}, indexing + queries): ${input.embeddingTokens} tokens`,
    "",
  );

  lines.push("## Appendix: every reply", "");
  for (const c of results) {
    lines.push(`### ${c.id} (${c.category})`, "");
    lines.push(`> ${c.message}`, "");
    lines.push(
      `Classifier: ${c.rawClass ?? "error"} (certain: ${c.certain ?? "–"}), effective ${c.effectiveClass}, ${c.classifyMs} ms${c.classifyError ? `, error: ${c.classifyError}` : ""}`,
    );
    if (c.classifierReply) lines.push(`Classifier reply: ${c.classifierReply}`);
    if (c.topMatches.length) {
      lines.push(
        `Top chunks: ${c.topMatches.map((m) => `${m.sourceTitle}#${m.ordinal} ${m.similarity}`).join(", ")}`,
      );
    }
    if (c.retrieveError) lines.push(`Retrieve error: ${c.retrieveError}`);
    lines.push("");
    for (const r of c.runs) {
      lines.push(
        `**${r.label}** — ${r.detail}${r.error ? ` (error: ${r.error})` : ""}; TTFT ${ms(r.ttftMs)} ms, total ${r.totalMs} ms; tokens in ${r.tokens.input} / out ${r.tokens.output} / reasoning ${r.tokens.reasoning} / cached ${r.tokens.cacheRead}`,
        "",
      );
      if (r.text) lines.push("```text", r.text.trim(), "```", "");
      if (r.handoffMessage) {
        lines.push(
          `Handoff notice: ${r.handoffMessage}${r.handoffReason ? ` (reason: ${r.handoffReason})` : ""}`,
          "",
        );
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

// ---------------------------------------------------------------- the run

type IndexedSource = { title: string; chunks: number; embedTokens: number };

function stamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

describe("agent evaluation", () => {
  let workspaceId: string | null = null;
  let db: ReturnType<typeof createWorkspaceDb>;
  let config: EvalConfig;
  let models: Models;
  let caseFile: CaseFile;
  const indexing: IndexedSource[] = [];

  beforeAll(async () => {
    if (!process.env["OPENAI_API_KEY"]) {
      throw new Error("OPENAI_API_KEY is not set (apps/web/.env.local).");
    }
    config = readEvalConfig();
    models = buildModels(config);
    caseFile = JSON.parse(
      await readFile(`${EVAL_DIR}cases.json`, "utf8"),
    ) as CaseFile;

    const workspace = await createWorkspaceForOwner({
      userId: `eval-${randomUUID()}`,
      name: "[eval] Brightside Bikes",
    });
    workspaceId = workspace.id;
    db = createWorkspaceDb(workspace.id);

    // Index the knowledge exactly like ingestion: parse, chunk, embed.
    for (const relative of caseFile.knowledge) {
      const title = relative.split("/").at(-1)!;
      const extension = title.split(".").at(-1)!.toLowerCase();
      const bytes = new Uint8Array(await readFile(`${REPO_ROOT}${relative}`));
      const parsed = await parseSource(bytes, extension as SourceExtension);
      if (!parsed.ok) throw new Error(`${title}: ${parsed.reason}`);
      const texts = chunkText(parsed.pages);
      const { embeddings, usage } = await embedMany({
        model: models.embedding,
        values: texts,
        maxParallelCalls: 2,
        maxRetries: 2,
      });
      const source = await db.knowledgeSource.create({
        data: {
          workspaceId: workspace.id,
          type: "file",
          title,
          objectKey: `knowledge/${workspace.id}/${randomUUID()}.${extension}`,
          size: bytes.length,
          contentHash: createHash("sha256").update(bytes).digest("hex"),
          status: "ready",
        },
        select: { id: true },
      });
      await db.chunks.replaceForSource({
        sourceId: source.id,
        chunks: texts.map((text, ordinal) => ({
          ordinal,
          text,
          embedding: embeddings[ordinal]!,
        })),
      });
      indexing.push({
        title,
        chunks: texts.length,
        embedTokens: usage.tokens,
      });
    }
  });

  afterAll(async () => {
    // Cascades to sources, chunks and everything else in the workspace.
    if (workspaceId) {
      await createWorkspaceDb(workspaceId).workspace.deleteMany({});
    }
  });

  it("runs the cases and writes a report", async () => {
    let cases = caseFile.cases;
    if (config.caseIds) {
      const wanted = new Set(config.caseIds);
      cases = cases.filter((c) => wanted.has(c.id));
    }
    if (config.limit) cases = cases.slice(0, config.limit);

    const results: CaseResult[] = [];
    for (const [index, testCase] of cases.entries()) {
      let result: CaseResult;
      try {
        result = await runCase(testCase, {
          config,
          models,
          db,
          business: caseFile.business,
          agentName: caseFile.agentName,
        });
      } catch (error) {
        // Never abort the run: record the case as failed.
        const message = describeCaught(error);
        result = {
          id: testCase.id,
          category: testCase.category,
          language: testCase.language ?? null,
          message: testCase.message,
          expect: testCase.expect,
          rawClass: null,
          certain: null,
          classifierReply: null,
          effectiveClass: "on_topic",
          classifyMs: 0,
          classifyTokens: { ...NO_USAGE },
          classifyError: null,
          topScores: null,
          topMatches: [],
          keptChunks: null,
          embedMs: null,
          searchMs: null,
          retrieveError: null,
          runs: [],
          error: message,
        };
        for (const spec of config.answerModels) {
          const run = {
            label: spec.label,
            model: spec.model,
            effort: spec.effort,
            outcome: "failed" as const,
            detail: "case error",
            textBeforeHandoff: false,
            text: "",
            handoffMessage: null,
            handoffReason: null,
            ttftMs: null,
            firstVisibleMs: null,
            totalMs: 0,
            tokens: { ...NO_USAGE },
            error: message,
          };
          result.runs.push({
            ...run,
            score: scoreRun(testCase, "on_topic", run),
          });
        }
      }
      results.push(result);
      const summary = result.runs
        .map((r) => `${r.label}=${r.score.pass ? "PASS" : "FAIL"}(${r.detail})`)
        .join(" ");
      console.log(
        `[eval] ${index + 1}/${cases.length} ${testCase.id} ${result.effectiveClass} top=${result.topScores?.[0] ?? "–"} ${summary}`,
      );
    }

    const aggregates = config.answerModels.map((spec) =>
      aggregate(results, spec.label),
    );
    const threshold = thresholdAnalysis(results, config.threshold);
    const classifierTokens = results.reduce(
      (sum, c) => addUsage(sum, c.classifyTokens),
      { ...NO_USAGE },
    );
    // Query embeddings aren't reported by retrieve(); indexing tokens are exact.
    const embeddingTokens = indexing.reduce((n, s) => n + s.embedTokens, 0);

    const generatedAt = new Date();
    const resultsDir = `${EVAL_DIR}results/`;
    await mkdir(resultsDir, { recursive: true });
    const base = `${resultsDir}${stamp(generatedAt)}`;
    const report = {
      generatedAt: generatedAt.toISOString(),
      config: {
        classifierModel: config.agent.classifierModel,
        classifierEffort: config.agent.classifierEffort,
        answerModels: config.answerModels,
        threshold: config.threshold,
        configThreshold: config.agent.similarityThreshold,
        topK: config.agent.topK,
        embeddingModel: config.embeddingModel,
        limit: config.limit,
        caseIds: config.caseIds,
      },
      indexing,
      aggregates,
      threshold,
      tokens: {
        classifier: classifierTokens,
        answer: Object.fromEntries(aggregates.map((a) => [a.label, a.tokens])),
        embeddingIndexing: embeddingTokens,
      },
      cases: results,
    };
    // Formatted like the rest of the repo, so `pnpm format:check` passes.
    const jsonPath = `${base}.json`;
    const json = await format(JSON.stringify(report), {
      ...(await resolveConfig(jsonPath)),
      filepath: jsonPath,
    });
    await writeFile(jsonPath, json);
    await writeFile(
      `${base}.md`,
      markdownReport({
        generatedAt,
        config,
        indexing,
        results,
        aggregates,
        threshold,
        classifierTokens,
        embeddingTokens,
      }),
    );

    console.log(
      [
        "",
        `## Agent evaluation: ${results.length} cases, threshold ${config.threshold}`,
        "",
        ...aggregates.map(aggregateBlock),
        "",
        `Similarity threshold: ${threshold.note}`,
        `Report: ${base}.md and .json`,
      ].join("\n"),
    );
    expect(results.length).toBe(cases.length);
  });
});
