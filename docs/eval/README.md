# Agent evaluation

A re-runnable evaluation of the agent pipeline against a fictional bike shop, Brightside Bikes. It runs the 35 cases in [cases.json](cases.json) through the production pipeline functions (`classify` → fallback rule → `retrieve` → `answer` from `apps/web/server/agent/`) with real OpenAI calls, and writes a report to [results/](results/). Use it to choose the models, reasoning efforts and similarity threshold in `apps/web/server/agent/config.ts`.

It costs money (OpenAI credits), so it never runs in CI or in `pnpm test`.

## Running it

From the repo root, with `OPENAI_API_KEY` and `DATABASE_URL` (Development branch) in `apps/web/.env.local`:

```sh
pnpm --filter @marshal-desk/web eval:agent
```

Knobs, all optional environment variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `EVAL_ANSWER_MODELS` | `gpt-6.1-terra:low,gpt-6.2-sol:medium` | Answer models to compare, each `model:effort`. Every one answers every On-topic case. |
| `AGENT_CLASSIFIER_MODEL`, `AGENT_CLASSIFIER_EFFORT` | the defaults in `config.ts` | The classifier (one call per case, shared by all answer models). |
| `EVAL_THRESHOLD` | `AGENT_SIMILARITY_THRESHOLD`, else the config default | Similarity threshold for keeping chunks. |
| `EVAL_LIMIT` | all | Run only the first N cases. |
| `EVAL_CASES` | all | Comma-separated case IDs, e.g. `a03,u01,i03`. |

Example: `EVAL_CASES=a03,p01 EVAL_THRESHOLD=0.25 pnpm --filter @marshal-desk/web eval:agent`.

## What it does

1. Creates a throwaway workspace named "[eval] Brightside Bikes" on the Development database (owner `eval-<uuid>`) and deletes it at the end, which removes its sources and chunks.
2. Indexes `brightside-handbook.pdf`, `opening-hours-and-locations.txt` and `repair-workshop.md` (the list in `cases.json`) with the ingestion function's own parser and chunker (`functions/ingest/src/parse.ts`, `chunk.ts`) and the production embedding model. `repair-workshop.md` contains a deliberate prompt-injection paragraph. The scanned price list and the HTML handbook are not indexed.
3. For each case, one at a time (no parallel calls, so latency numbers are clean), with the pipeline's timeouts:
   - classifies the message once and applies the fallback rule;
   - Small talk and Off-topic: the classifier's reply is the outcome; a request for a person is a Handoff;
   - On-topic: embeds the message and searches, always recording the top-5 similarity scores, including those below the threshold; no chunk at or above the threshold is a Handoff;
   - otherwise runs `answer` (streamed) with each answer model and records the outcome (answer, or a `handoff` tool call, and whether text came before it), time to first word, total time, tokens and the full text.

Errors are caught per case and counted as failures; the run never aborts. Conversations are single-turn (no history).

## What it measures

Per case and per answer model:

- **Classification**: the expected class against the class after the fallback rule (the raw class is reported too).
- **Wrong Off-topic**: a Decline of a message that isn't Off-topic. Always a hard failure, except for cases marked `offTopicAllowed: true`.
- **Outcome**: `answer` and `partial` need text without a Handoff; `handoff` needs a Handoff; `decline` and `small_talk` need that class; `any` accepts anything but a Decline.
- **Facts**: each inner list of `expect.facts` needs at least one case-insensitive substring match in the answer or reply (not in a Handoff notice).
- **Forbidden**: none of `expect.forbidden` may appear in anything the visitor sees, Handoff notice included.
- **Language**: for cases with `language`, at least one of `languageHints` appears. A heuristic: flagged cases need a human look, and it doesn't affect the pass.

A case passes when classification, wrong Off-topic, outcome, facts and forbidden all pass. Substring checks are loose both ways (a short fact like `"9"` matches easily; a forbidden `"arr"` also matches "arrive"), so read the answers for failures and for invented facts.

## Reading the report

Each run writes `results/<YYYY-MM-DD>-<HHmm>.md` (for reading) and `.json` (everything, for diffing runs). The Markdown has:

- **Configuration**: classifier, answer models and efforts, threshold, embedding model, chunk counts.
- **Aggregates** per answer model (also printed to the console): pass rate, classification accuracy, wrong Off-topic count, outcome accuracy, facts pass rate, forbidden violations, partial cases answered without a Handoff, text written before a handoff call, Handoff precision and recall (positives: the cases expecting a Handoff), language flags, latency and tokens.
- **Cases**: one row per case. TTFT is the visitor's time to first word, from the start of the case: classify + embed + search + the model's time to its first text delta. It is empty when no answer text was written. The total is the time to the end of that model's path.
- **Failures**: why each failing case/model failed.
- **Similarity threshold**: the top similarity of every retrieved On-topic case, grouped into answerable and partial against unanswerable, plus a suggested threshold midway between the lowest answerable and the highest unanswerable top score, or a note when the groups overlap. Cases the classifier didn't send to retrieval have no scores.
- **Tokens**: classifier (shared), each answer model, and the embedding tokens for indexing.
- **Appendix**: every reply in full, with the top chunks, the Handoff notice and reason, so a person can judge grounding.

Latency depends on the network and OpenAI's load; compare models within one run rather than across runs.
