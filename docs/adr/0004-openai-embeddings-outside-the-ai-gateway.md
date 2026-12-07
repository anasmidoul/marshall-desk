---
status: superseded by ADR-0008
---

# OpenAI embeddings called directly, outside the AI Gateway

> Superseded by [ADR 0008](0008-all-model-calls-go-to-openai-directly.md): all model calls, chat and embeddings, now go to OpenAI directly, and the Neon AI Gateway is not used.

Chat models (classifier and answer) go through the Neon AI Gateway. Embeddings use OpenAI `text-embedding-3-small` (1536 dimensions) called directly with an OpenAI key, because the Neon AI Gateway offers no OpenAI embedding models; it only offers `qwen3-embedding-0-6b`, `gte-large-en` and `bge-large-en`.

## Considered options

- **Neon AI Gateway's `qwen3-embedding-0-6b`.** One credential and one bill, but a less proven model.
- **Vercel AI Gateway for everything.** Would duplicate the gateway role Neon already fills.

## Consequences

- Two model credentials to manage: the Neon AI Gateway token and an OpenAI API key.
- The embedding model is fixed in the schema (`vector(1536)`) and in every stored chunk. Changing it later means a migration and re-embedding every knowledge source, so it was chosen up front while the chat models stay open.
- Ingestion (Neon Functions) and the agent pipeline (Next.js) must use the exact same embedding model.
