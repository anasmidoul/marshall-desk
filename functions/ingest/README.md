# ingest (Neon Function)

Indexes knowledge sources. The `knowledge-object-created` trigger in `neon.ts` (`storage_object_created`, bucket `uploads`, prefix `knowledge/`) POSTs here for every new object. Every PDF/MD/TXT upload and every saved or edited text source ends **Ready** (chunks embedded and stored) or **Failed** with a reason shown to the owner, and the dashboard gets a `knowledge.source` event in the workspace room.

| File | Holds |
| --- | --- |
| `index.ts` | Entry point; wires the real dependencies on the first delivery, so the bundle loads without env |
| `src/handler.ts` | Request checks, trigger envelope (zod), outcome → status code, one JSON log line per invocation |
| `src/ingest.ts` | `ingestObject({ objectKey, attempt }, deps)`: the pipeline and its retry policy |
| `src/parse.ts` | PDF (unpdf) and UTF-8 text extraction; owner-facing failure reasons |
| `src/chunk.ts` | `chunkText(pages)`: the pure chunker |
| `src/deps.ts` | S3 storage, OpenAI embeddings (AI SDK), realtime publisher, database |

## Pipeline

1. `x-neon-trigger-invocation-id` missing → 403; not POST → 405; body not a trigger envelope → 400. Another bucket, another prefix or a key that isn't `knowledge/<workspaceId>/<uuid>.<pdf|md|markdown|txt>` → 200, ignored.
2. The workspace comes only from `findKnowledgeSourceByObjectKey(key)`; everything after runs through `createWorkspaceDb(row.workspaceId)`.
3. No row: object gone (S3 `HeadObject`, nothing downloaded) → 200 no-op (replaced or deleted). Object present → 503 `Retry-After: 15` until the 9th attempt (about 2 minutes: files are PUT before `confirmFile`, replacements get their key before the row moves), then 200 and a `row-missing` log line.
4. Download (cap: 10 MB + 64 KB; bigger → Failed), SHA-256. Same hash as the row and status Ready → 200, `skipped-unchanged`.
5. Parse and chunk. Unreadable content → Failed with a reason. A PDF over 500 pages is refused before its text is read, and reading a PDF stops after 30 s (it yields between pages so the deadline is checked).
6. Embed (`text-embedding-3-small`, 1536 dimensions, `embedMany` with `maxParallelCalls: 2`, `maxRetries: 2`). Failure → 503 `Retry-After: 60` until the final attempt, then Failed ("Couldn't index this source right now. Try uploading it again."). A delivery is final when `attempt >= 3` **and** the row has pointed at the key for at least 100 s (`RETRY.transient.minRowAgeSeconds`, from the row's `updatedAt`): `attempt` also counts the row-missing deliveries, so without the age check a row that appeared on attempt 4 would get no transient retry at all.
7. One transaction: `updateManyAndReturn where { id, objectKey: key }` → Ready, first, so it row-locks the source and concurrent deliveries for the key serialize; then `chunks.replaceForSource`. No row updated → `superseded`, 200, nothing written: a late or duplicate event for an older key never overwrites newer chunks or status.
8. Failed is written with the same guard and also deletes the source's chunks (search doesn't filter by status, so a failed replacement must not keep the previous version's chunks). A transient Failed (the final attempt giving up on an embedding or unexpected error) is also guarded by `status <> ready`: if another delivery for the same key already made the source Ready, nothing is written and the outcome is `already-ready` (200). A deterministic failure (the content itself) keeps the plain key guard.
9. Unexpected errors (database, storage) → 503 with `Retry-After: 60`, so the trigger retries on the same schedule as an embedding retry; on the final attempt (same rule as step 6) the source is marked Failed instead.
10. After a commit (Ready or Failed): `knowledge.source` {sourceId, status, failureReason, updatedAt} to `workspaceRoom(workspaceId)`. A failed publish never fails the work; without `REALTIME_PUBLISH_URL`/`SECRET` the function logs a warning and publishes nothing.

`attempt` is `previous_attempts.length + previous_attempts_omitted + 1`.

## Neon retry contract

The retry policy (`RETRY` in `src/ingest.ts`) relies on how Neon Function Triggers redeliver, not all of which Neon documents:

- Only a 2xx ends a delivery. A 503 with `Retry-After` is assumed to schedule the next attempt after that many seconds; any other non-2xx is retried on Neon's own backoff.
- Neon does not document how many times it retries. The row-missing path assumes **at least 9 attempts** (one 503 per 15 s for about two minutes); the transient path needs 3 attempts after the row exists, so in the worst case (row appearing near the end of the row-missing window) about 12. If Neon stops sooner, the last delivery is lost.
- Earlier attempts arrive in `previous_attempts` (possibly truncated, with `previous_attempts_omitted` as a count or `true`, which is read as 100).

**Limitation: a source may stay Processing.** If Neon stops retrying before a final attempt is reached (fewer retries than assumed, or the function keeps timing out), nothing marks the source Failed and it stays Processing. The owner can retry a text source by saving it again (`updateText` re-uploads it when the source isn't Ready, even with unchanged text) and a file by uploading it again. A sweeper for stale Processing rows is not built.

## Chunking

| Setting | Value |
| --- | --- |
| Chunk size | at most 1,200 characters |
| Overlap | up to 200 characters of the previous chunk's end, cut at a word boundary; text without whitespace (CJK, a cut word) is cut between characters |
| Packing | greedy over paragraphs (blank-line separated); a paragraph over 1,200 characters is split into sentences (after `.`, `!`, `?`, `…` plus whitespace, or after `。`, `！`, `？` with or without it), a sentence over 1,200 into words, a word over 1,200 is cut between code points (never inside a surrogate pair) |
| Whitespace | CRLF → LF, runs of spaces/tabs → one space, lines trimmed, blank-line runs → one; control characters and lone surrogates removed |
| Order | pages in order, running on into each other; blank pages and empty chunks dropped |
| Limit | 2,000 chunks per source (about two million characters); more → Failed |

The chunk limit bounds the write path: all chunks go in one interactive transaction. Prisma's default 5-second limit was too short (from a laptop to the Development branch, 1,000 chunks took about 3 s and 2,000 timed out), so the commit transaction allows 60 s (`maxWait` 10 s for a concurrent delivery holding the row lock).

## Failure reasons

| Case | Reason |
| --- | --- |
| Empty file / whitespace only | The file is empty. |
| PDF with no extractable text (scans, images) | No readable text found. Upload a PDF with selectable text; scanned pages aren't supported. |
| Corrupt PDF | This PDF couldn't be read. It may be damaged; export it again and upload it. |
| Encrypted PDF | This PDF is password-protected. Remove the password and upload it again. |
| Over the size cap | This file is larger than 10 MB. Upload a smaller file. |
| Over 2,000 chunks | This source is too long to index. Split it into smaller files and upload them separately. |
| PDF over 500 pages | This PDF has more than 500 pages. Split it into smaller files and upload them separately. |
| PDF still being read after 30 s | This PDF took too long to read. Split it into smaller files or export it again, then upload it. |
| Embedding or unexpected error on the last attempt | Couldn't index this source right now. Try uploading it again. |

## Environment

Neon injects `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3` and `AWS_REGION`. `neon.ts` declares `DATABASE_URL` (pooled, `app_runtime` role), `OPENAI_API_KEY`, `REALTIME_PUBLISH_URL` and `REALTIME_PUBLISH_SECRET`.

## Logs

One JSON line per invocation: `fn`, `invocationId`, `attempt`, `outcome` (`ready`, `failed`, `skipped-unchanged`, `superseded`, `already-ready`, `object-gone`, `row-missing-retry`, `row-missing`, `embed-retry`, `ignored`, `error`), `sourceId`, `chunks`, `reason`, `error` (error name and code only), `timings` (download, parse, embed, commit, ms) and total `ms`. File content, chunk text and secrets are never logged.

## Tests

```bash
pnpm --filter @marshal-desk/ingest test
```

Vitest against the Development database (`DATABASE_URL` from `apps/web/.env.local`, else `packages/db/.env`), with in-memory storage, deterministic fake embeddings and a recording publisher. No OpenAI calls.
