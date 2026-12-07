---
status: accepted
---

# All model calls go to OpenAI directly

Every model call, the classifier, the answer model and embeddings, goes straight to OpenAI with one `OPENAI_API_KEY`, through the Vercel AI SDK 7 (`ai`) and `@ai-sdk/openai` 4. The Neon AI Gateway is not used: `neon.ts` declares no `aiGateway`, and `@neon/ai-sdk-provider` is removed. This supersedes [ADR 0004](0004-openai-embeddings-outside-the-ai-gateway.md), which sent the chat models through the gateway and only embeddings to OpenAI.

## Models

Confirmed by the evaluation in `docs/eval/` (cases plus `apps/web/evals/agent.eval.ts`, run with `pnpm --filter @marshal-desk/web eval:agent`):

| Role | Model | Settings |
| --- | --- | --- |
| Classifier | `gpt-6-luna` | Reasoning effort `none`; Responses API; strict JSON-schema output |
| Answers | `gpt-6.1-terra` | Reasoning effort `low`; Responses API; streaming plus a `handoff` tool (reason + visitor-facing message) |
| Embeddings | `text-embedding-3-small` | 1536 dimensions, cosine |

- Runner-up for answers: `gpt-6.2-sol` at effort `medium`. `gpt-6.2-sol` and `gpt-6.2-astra` reject effort `none`.
- Not allowed: `gpt-5-nano` and `gpt-5-mini`, which OpenAI shuts down on 2026-12-11.
- Reasoning effort is always set explicitly. GPT-6 models default to `medium`, which adds seconds to every reply.
- Fixed instructions come first in every request, so OpenAI's prompt caching applies; per-conversation content follows.
- Chat model settings live in one module, `apps/web/server/agent/config.ts`, with env overrides (`AGENT_CLASSIFIER_MODEL`, `AGENT_CLASSIFIER_EFFORT`, `AGENT_ANSWER_MODEL`, `AGENT_ANSWER_EFFORT`, `AGENT_SIMILARITY_THRESHOLD`). The embedding model and dimensions are constants in `packages/shared` (`EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS`), used by both the ingestion function and Next.js, because stored vectors and query vectors must come from the same model.

## Classifier fallback rule

Enforced in server code, not only in the prompt:

- **Off-topic** (a Decline) only when the classifier is certain. Anything uncertain is **On-topic**.
- **Small talk** also needs certainty; otherwise On-topic.
- Any classifier failure (error, timeout, refusal, output that doesn't match the schema) is treated as On-topic.
- A visitor asking for a human is a Handoff.
- Small talk replies and Declines come from the same classifier call, in the visitor's language.

The reasoning: a wrong Decline turns away a real customer, while a wrong On-topic costs one retrieval and, if nothing matches, ends in a Handoff to a person.

## Why not the Neon AI Gateway

- It offers no OpenAI embedding models, so OpenAI was needed for embeddings anyway ([ADR 0004](0004-openai-embeddings-outside-the-ai-gateway.md)).
- It bills separately from the OpenAI credits the project already has.
- Spending caps and rate limits on the gateway were a concern for a free, open product with no usage caps of its own.
- One provider and one key is simpler: one SDK provider, one secret in Next.js and in the ingestion function, one set of model behaviours to evaluate.

## Considered options

- **Neon AI Gateway for chat models, OpenAI for embeddings** ([ADR 0004](0004-openai-embeddings-outside-the-ai-gateway.md)). Two credentials and two bills, and `@neon/ai-sdk-provider` depended on AI SDK v6-era provider packages.
- **Neon AI Gateway for everything**, using its `qwen3-embedding-0-6b`. One credential, but a less proven embedding model and the same billing and limits concerns.
- **Gemini directly through `@ai-sdk/google`.** Workable; see the note below.

## Gemini note

Gemini does support function calling, so it remains a possible later switch. What would differ:

- **Called directly via `@ai-sdk/google`.** Google's JSON-schema subset strips length and uniqueness constraints and rejects large or deeply nested schemas. "Thought signatures" must be round-tripped unchanged in tool loops, so SDK response messages have to be persisted as returned. Tools combined with structured output is in preview.
- **Through the Neon AI Gateway.** Parallel tool calls can't be disabled. Some models return array content unless Neon's provider is used. Gemini 4 rejects `temperature` and reasoning effort. Whether thought signatures survive the gateway is undocumented.

So the classifier schema stays simple (flat, no length or uniqueness constraints doing real work), and the answer loop tolerates several tool calls in one step, which keeps a later switch cheap.

## Consequences

- One model credential (`OPENAI_API_KEY`) in Next.js and in the ingestion function; no AI Gateway token.
- Model choice is a config change, not a code change, but any change is checked with the evaluation in `docs/eval/` first.
- The embedding model is still fixed in the schema (`vector(1536)`) and in every stored chunk. Changing it means a migration and re-embedding every knowledge source.
- Text-only models: image attachments and image-based answers are out of v1.
- The model bill goes to the project's OpenAI account, with no gateway-side caps; this is accepted for the showcase (PRD Non-goals).
