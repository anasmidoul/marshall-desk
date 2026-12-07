// The production models: OpenAI directly with one OPENAI_API_KEY (ADR 0008).
// Built on first use, so importing this module needs no environment.
import { createOpenAI, type OpenAIProvider } from "@ai-sdk/openai";
import { EMBEDDING_MODEL } from "@marshal-desk/shared";
import type { EmbeddingModel, LanguageModel } from "ai";

import type { AgentConfig } from "./config";

export type AgentModels = {
  classifier: LanguageModel;
  answer: LanguageModel;
  embedding: EmbeddingModel;
};

let provider: { key: string; openai: OpenAIProvider } | undefined;

function openAI(): OpenAIProvider {
  const apiKey = process.env["OPENAI_API_KEY"];
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set.");
  if (provider?.key !== apiKey) {
    provider = { key: apiKey, openai: createOpenAI({ apiKey }) };
  }
  return provider.openai;
}

/** The classifier, answer and embedding models for `config` (Responses API). */
export function openAIModels(config: AgentConfig): AgentModels {
  const openai = openAI();
  return {
    classifier: openai(config.classifierModel),
    answer: openai(config.answerModel),
    embedding: openai.embedding(EMBEDDING_MODEL),
  };
}
