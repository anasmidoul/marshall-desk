/**
 * ingestObject against the real Development database as the app role, with
 * in-memory storage, deterministic embeddings and a recording publisher.
 *
 * Workspaces are fictional ("[test]"), with user IDs unique per run; afterAll
 * deletes them (sources and chunks go with them through ON DELETE CASCADE).
 */
import { createHash, randomUUID } from "node:crypto";

import {
  createWorkspaceDb,
  createWorkspaceForOwner,
  findKnowledgeSourceByObjectKey,
  type WorkspaceDb,
} from "@marshal-desk/db";
import { workspaceRoom } from "@marshal-desk/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createHandler } from "../src/handler";
import { ingestObject, RETRY, type IngestDeps } from "../src/ingest";
import { REASONS } from "../src/parse";
import {
  BLANK_PDF,
  CORRUPT_PDF,
  fakeEmbedder,
  FakeStorage,
  fakeVector,
  recordingPublisher,
  TEXT_PDF,
} from "./fixtures";

const runId = randomUUID().slice(0, 8);
const createdWorkspaceIds = new Set<string>();

type Ws = { id: string; db: WorkspaceDb };
let a: Ws;
let b: Ws;

async function workspace(label: string): Promise<Ws> {
  const created = await createWorkspaceForOwner({
    userId: `ingest-test-${runId}-${label}`,
    name: `[test] Ingest ${label}`,
  });
  createdWorkspaceIds.add(created.id);
  return { id: created.id, db: createWorkspaceDb(created.id) };
}

beforeAll(async () => {
  a = await workspace("a");
  b = await workspace("b");
});

afterAll(async () => {
  for (const id of createdWorkspaceIds) {
    await createWorkspaceDb(id).workspace.deleteMany({});
  }
});

const sha256 = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

const LONG_TEXT = Array.from(
  { length: 40 },
  (_, i) =>
    `Paragraph ${i}: orders ship within two working days and returns are accepted for thirty days after delivery.`,
).join("\n\n");

function setup(overrides: Partial<IngestDeps> = {}) {
  const storage = new FakeStorage();
  const publisher = recordingPublisher();
  const embed = fakeEmbedder();
  const deps: IngestDeps = {
    lookup: findKnowledgeSourceByObjectKey,
    openDb: createWorkspaceDb,
    storage,
    embed,
    publisher,
    now: () => new Date(),
    ...overrides,
  };
  return { deps, storage, publisher, embed };
}

/** Far enough ahead that a row created now counts as old enough to give up on. */
const ROW_OLD_ENOUGH_MS = (RETRY.transient.minRowAgeSeconds + 1) * 1000;

let titleCounter = 0;

/** A source row plus its object, as createText / confirmFile leave them. */
async function addSource(
  ws: Ws,
  storage: FakeStorage,
  options: {
    content: string | Uint8Array;
    extension?: "txt" | "md" | "pdf";
    keyWorkspaceId?: string;
  },
) {
  const extension = options.extension ?? "txt";
  const key = `knowledge/${options.keyWorkspaceId ?? ws.id}/${randomUUID()}.${extension}`;
  storage.put(key, options.content);
  const isText = extension === "txt" && typeof options.content === "string";
  const source = await ws.db.knowledgeSource.create({
    data: {
      workspaceId: ws.id,
      type: isText ? "text" : "file",
      title: `Source ${runId} ${++titleCounter}.${extension}`,
      objectKey: key,
      size: options.content.length,
      contentHash:
        isText && typeof options.content === "string"
          ? sha256(options.content)
          : null,
    },
  });
  return { key, source };
}

const chunksOf = (ws: Ws, sourceId: string) =>
  ws.db.chunk.findMany({
    where: { sourceId },
    orderBy: { ordinal: "asc" },
    select: { id: true, ordinal: true, text: true },
  });

const sourceOf = (ws: Ws, id: string) =>
  ws.db.knowledgeSource.findFirstOrThrow({ where: { id } });

describe("ingestObject", () => {
  it("indexes a text source: Ready, chunks stored, hash set, one event", async () => {
    const { deps, storage, publisher } = setup();
    const { key, source } = await addSource(a, storage, { content: LONG_TEXT });

    const result = await ingestObject({ objectKey: key, attempt: 1 }, deps);

    expect(result.outcome).toBe("ready");
    const chunkCount = await a.db.chunk.count({
      where: { sourceId: source.id },
    });
    expect(chunkCount).toBeGreaterThan(1);
    expect(result).toMatchObject({ chunks: chunkCount });
    const row = await sourceOf(a, source.id);
    expect(row.status).toBe("ready");
    expect(row.contentHash).toBe(sha256(LONG_TEXT));
    expect(row.failureReason).toBeNull();
    expect(publisher.events).toHaveLength(1);
    expect(publisher.events[0]).toMatchObject({
      party: "workspace",
      room: workspaceRoom(a.id),
      event: {
        type: "knowledge.source",
        sourceId: source.id,
        status: "ready",
        failureReason: null,
        updatedAt: row.updatedAt.toISOString(),
      },
    });
  });

  it("indexes a PDF with selectable text", async () => {
    const { deps, storage } = setup();
    const { key, source } = await addSource(a, storage, {
      content: TEXT_PDF,
      extension: "pdf",
    });
    expect(
      (await ingestObject({ objectKey: key, attempt: 1 }, deps)).outcome,
    ).toBe("ready");
    const chunks = await chunksOf(a, source.id);
    expect(chunks.map((chunk) => chunk.text)).toEqual([
      "Refunds are issued within 14 days.",
    ]);
  });

  it("skips a duplicate delivery of unchanged content", async () => {
    const { deps, storage, publisher, embed } = setup();
    const { key, source } = await addSource(a, storage, { content: LONG_TEXT });
    await ingestObject({ objectKey: key, attempt: 1 }, deps);
    const before = await chunksOf(a, source.id);

    const again = await ingestObject({ objectKey: key, attempt: 1 }, deps);

    expect(again.outcome).toBe("skipped-unchanged");
    expect(await chunksOf(a, source.id)).toEqual(before);
    expect(embed.calls).toBe(1);
    expect(publisher.events).toHaveLength(1);
  });

  it("ignores an out-of-order event for an old key after the row moved to a new key", async () => {
    const { deps, storage, publisher } = setup();
    const { key: oldKey, source } = await addSource(a, storage, {
      content: "Old content about shipping.",
    });
    await ingestObject({ objectKey: oldKey, attempt: 1 }, deps);

    // An edit: new object, row repointed (as updateText does).
    const newKey = `knowledge/${a.id}/${randomUUID()}.txt`;
    const newText = "New content about returns.";
    storage.put(newKey, newText);
    await a.db.knowledgeSource.update({
      where: { id: source.id },
      data: {
        objectKey: newKey,
        contentHash: sha256(newText),
        status: "processing",
      },
    });
    await ingestObject({ objectKey: newKey, attempt: 1 }, deps);
    const newChunks = await chunksOf(a, source.id);
    expect(newChunks.map((chunk) => chunk.text)).toEqual([newText]);
    const events = publisher.events.length;

    // The old object still exists (not yet deleted) and its event arrives late.
    const late = await ingestObject(
      { objectKey: oldKey, attempt: RETRY.rowMissing.maxAttempts },
      deps,
    );
    expect(late.outcome).toBe("row-missing");
    // Once the old object is deleted, the event is a no-op straight away.
    storage.objects.delete(oldKey);
    expect(
      (await ingestObject({ objectKey: oldKey, attempt: 1 }, deps)).outcome,
    ).toBe("object-gone");

    expect(await chunksOf(a, source.id)).toEqual(newChunks);
    expect((await sourceOf(a, source.id)).status).toBe("ready");
    expect(publisher.events).toHaveLength(events);
  });

  it("does not commit when the row is repointed while the old key is being processed (superseded)", async () => {
    const { deps, storage, publisher } = setup();
    const { key: oldKey, source } = await addSource(a, storage, {
      content: "Version one.",
    });
    const staleRow = await findKnowledgeSourceByObjectKey(oldKey);
    const newKey = `knowledge/${a.id}/${randomUUID()}.txt`;
    storage.put(newKey, "Version two.");
    await a.db.knowledgeSource.update({
      where: { id: source.id },
      data: { objectKey: newKey, contentHash: sha256("Version two.") },
    });
    await ingestObject({ objectKey: newKey, attempt: 1 }, deps);
    const newChunks = await chunksOf(a, source.id);

    // The old delivery looked the row up before the repoint.
    const result = await ingestObject(
      { objectKey: oldKey, attempt: 1 },
      { ...deps, lookup: async () => staleRow },
    );

    expect(result.outcome).toBe("superseded");
    expect(await chunksOf(a, source.id)).toEqual(newChunks);
    expect(publisher.events).toHaveLength(1);
    // A failure for the old key doesn't touch the row either.
    const failed = await ingestObject(
      { objectKey: oldKey, attempt: 1 },
      {
        ...deps,
        lookup: async () => staleRow,
        storage: {
          get: async () => new TextEncoder().encode("  "),
          head: async () => true,
        },
      },
    );
    expect(failed.outcome).toBe("superseded");
    expect((await sourceOf(a, source.id)).status).toBe("ready");
  });

  it("retries a missing row with Retry-After while attempts remain, then gives up", async () => {
    const { deps, storage } = setup();
    const key = `knowledge/${a.id}/${randomUUID()}.pdf`;
    storage.put(key, TEXT_PDF);

    const first = await ingestObject({ objectKey: key, attempt: 1 }, deps);
    expect(first).toMatchObject({
      outcome: "row-missing-retry",
      retryAfterSeconds: RETRY.rowMissing.retryAfterSeconds,
    });
    // Existence is checked without downloading the object.
    expect(storage.calls).toEqual([["head", key]]);
    const handle = createHandler(
      () => deps,
      () => {},
    );
    const response = await handle(
      trigger(key, RETRY.rowMissing.maxAttempts - 2),
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe(
      String(RETRY.rowMissing.retryAfterSeconds),
    );

    const last = await handle(trigger(key, RETRY.rowMissing.maxAttempts - 1));
    expect(last.status).toBe(200);
    expect(await last.json()).toEqual({ outcome: "row-missing" });
  });

  it("is a no-op when neither the row nor the object exists", async () => {
    const { deps } = setup();
    const key = `knowledge/${a.id}/${randomUUID()}.txt`;
    const handle = createHandler(
      () => deps,
      () => {},
    );
    const response = await handle(trigger(key, 0));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: "object-gone" });
  });

  it("fails an image-only PDF with 'No readable text found'", async () => {
    const { deps, storage, publisher } = setup();
    const { key, source } = await addSource(a, storage, {
      content: BLANK_PDF,
      extension: "pdf",
    });
    const result = await ingestObject({ objectKey: key, attempt: 1 }, deps);
    expect(result).toMatchObject({ outcome: "failed", reason: REASONS.noText });
    const row = await sourceOf(a, source.id);
    expect(row.status).toBe("failed");
    expect(row.failureReason).toContain("No readable text found");
    expect(publisher.events[0]?.event).toMatchObject({
      status: "failed",
      failureReason: REASONS.noText,
    });
  });

  it("fails a corrupt PDF", async () => {
    const { deps, storage } = setup();
    const { key, source } = await addSource(a, storage, {
      content: CORRUPT_PDF,
      extension: "pdf",
    });
    await ingestObject({ objectKey: key, attempt: 1 }, deps);
    const row = await sourceOf(a, source.id);
    expect(row.status).toBe("failed");
    expect(row.failureReason).toBe(REASONS.corrupt);
  });

  it("fails an empty TXT file", async () => {
    const { deps, storage } = setup();
    const { key, source } = await addSource(a, storage, {
      content: new Uint8Array(),
    });
    await ingestObject({ objectKey: key, attempt: 1 }, deps);
    const row = await sourceOf(a, source.id);
    expect(row.status).toBe("failed");
    expect(row.failureReason).toBe(REASONS.empty);
  });

  it("answers 503 with Retry-After for an embedding failure, and fails the source on the last attempt", async () => {
    const { deps, storage, publisher } = setup({
      embed: fakeEmbedder({ fail: true }),
      // The row has existed long enough for the transient retries.
      now: () => new Date(Date.now() + ROW_OLD_ENOUGH_MS),
    });
    const { key, source } = await addSource(a, storage, { content: LONG_TEXT });
    const handle = createHandler(
      () => deps,
      () => {},
    );

    const early = await handle(trigger(key, 0));
    expect(early.status).toBe(503);
    expect(early.headers.get("Retry-After")).toBe(
      String(RETRY.transient.retryAfterSeconds),
    );
    expect((await sourceOf(a, source.id)).status).toBe("processing");
    expect(publisher.events).toHaveLength(0);

    const last = await handle(trigger(key, RETRY.transient.maxAttempts - 1));
    expect(last.status).toBe(200);
    const row = await sourceOf(a, source.id);
    expect(row.status).toBe("failed");
    expect(row.failureReason).toBe(REASONS.unavailable);
    expect(publisher.events).toHaveLength(1);
  });

  it("drops the earlier version's chunks when a replacement fails", async () => {
    const { deps, storage } = setup();
    const { key, source } = await addSource(a, storage, { content: LONG_TEXT });
    await ingestObject({ objectKey: key, attempt: 1 }, deps);
    const newKey = `knowledge/${a.id}/${randomUUID()}.txt`;
    storage.put(newKey, "   ");
    await a.db.knowledgeSource.update({
      where: { id: source.id },
      data: { objectKey: newKey, status: "processing", contentHash: null },
    });
    await ingestObject({ objectKey: newKey, attempt: 1 }, deps);
    expect((await sourceOf(a, source.id)).status).toBe("failed");
    expect(await a.db.chunk.count({ where: { sourceId: source.id } })).toBe(0);
  });

  it("stores exactly one set of chunks for concurrent duplicate deliveries", async () => {
    const { deps, storage } = setup({ embed: fakeEmbedder({ delayMs: 50 }) });
    const { key, source } = await addSource(a, storage, { content: LONG_TEXT });

    const results = await Promise.all([
      ingestObject({ objectKey: key, attempt: 1 }, deps),
      ingestObject({ objectKey: key, attempt: 1 }, deps),
      ingestObject({ objectKey: key, attempt: 1 }, deps),
    ]);

    for (const result of results) {
      expect(["ready", "skipped-unchanged"]).toContain(result.outcome);
    }
    const chunks = await chunksOf(a, source.id);
    const expected = results.find((result) => result.outcome === "ready");
    expect(chunks).toHaveLength(
      expected && "chunks" in expected ? expected.chunks : -1,
    );
    expect(chunks.map((chunk) => chunk.ordinal)).toEqual(
      chunks.map((_, i) => i),
    );
    expect((await sourceOf(a, source.id)).status).toBe("ready");
  });

  it("deletes a source's chunks with the source (cascade)", async () => {
    const { deps, storage } = setup();
    const { key, source } = await addSource(a, storage, { content: LONG_TEXT });
    await ingestObject({ objectKey: key, attempt: 1 }, deps);
    expect(
      await a.db.chunk.count({ where: { sourceId: source.id } }),
    ).toBeGreaterThan(0);

    await a.db.knowledgeSource.deleteMany({ where: { id: source.id } });

    expect(await a.db.chunk.count({ where: { sourceId: source.id } })).toBe(0);
  });
});

describe("transient failures", () => {
  it("doesn't flip a source another delivery made Ready to Failed", async () => {
    const { deps, storage, publisher } = setup();
    const { key, source } = await addSource(a, storage, { content: LONG_TEXT });
    // This delivery looked the row up while it was still Processing...
    const staleRow = await findKnowledgeSourceByObjectKey(key);
    // ...then another delivery for the same key indexed it.
    expect(
      (await ingestObject({ objectKey: key, attempt: 1 }, deps)).outcome,
    ).toBe("ready");
    const chunks = await chunksOf(a, source.id);
    const events = publisher.events.length;

    // The late one fails to embed on its final attempt.
    const late = await ingestObject(
      { objectKey: key, attempt: RETRY.transient.maxAttempts },
      {
        ...deps,
        lookup: async () => staleRow,
        embed: fakeEmbedder({ fail: true }),
        now: () => new Date(Date.now() + ROW_OLD_ENOUGH_MS),
      },
    );

    expect(late.outcome).toBe("already-ready");
    const row = await sourceOf(a, source.id);
    expect(row.status).toBe("ready");
    expect(row.failureReason).toBeNull();
    expect(await chunksOf(a, source.id)).toEqual(chunks);
    expect(publisher.events).toHaveLength(events);
    const handle = createHandler(
      () => ({
        ...deps,
        lookup: async () => staleRow,
        embed: fakeEmbedder({ fail: true }),
        now: () => new Date(Date.now() + ROW_OLD_ENOUGH_MS),
      }),
      () => {},
    );
    const response = await handle(
      trigger(key, RETRY.transient.maxAttempts - 1),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: "already-ready" });
  });

  it("still fails a Ready source on a deterministic failure for its key", async () => {
    const { deps, storage } = setup();
    const { key, source } = await addSource(a, storage, { content: LONG_TEXT });
    const staleRow = await findKnowledgeSourceByObjectKey(key);
    await ingestObject({ objectKey: key, attempt: 1 }, deps);
    storage.put(key, "   ");
    const result = await ingestObject(
      { objectKey: key, attempt: 1 },
      { ...deps, lookup: async () => staleRow },
    );
    expect(result).toMatchObject({ outcome: "failed", reason: REASONS.empty });
    expect((await sourceOf(a, source.id)).status).toBe("failed");
  });

  it("counts transient attempts from when the row exists, not from the first delivery", async () => {
    const { deps, storage } = setup({ embed: fakeEmbedder({ fail: true }) });
    // Deliveries 1–3 found no row; the row appears just before delivery 4.
    const { key, source } = await addSource(a, storage, { content: LONG_TEXT });
    const attempt = RETRY.transient.maxAttempts + 1;

    const young = await ingestObject({ objectKey: key, attempt }, deps);
    expect(young).toMatchObject({
      outcome: "embed-retry",
      retryAfterSeconds: RETRY.transient.retryAfterSeconds,
    });
    expect((await sourceOf(a, source.id)).status).toBe("processing");

    // Unexpected errors follow the same rule: thrown (503) while young.
    const broken = {
      ...deps,
      storage: {
        get: async () => {
          throw new Error("storage down");
        },
        head: async () => true,
      },
    };
    await expect(
      ingestObject({ objectKey: key, attempt }, broken),
    ).rejects.toThrow("storage down");

    // Two retry intervals later the same attempt count is final.
    const old = await ingestObject(
      { objectKey: key, attempt },
      { ...deps, now: () => new Date(Date.now() + ROW_OLD_ENOUGH_MS) },
    );
    expect(old).toMatchObject({
      outcome: "failed",
      reason: REASONS.unavailable,
    });
  });
});

describe("workspace isolation", () => {
  it("keeps one workspace's chunks out of another's reads and search", async () => {
    const { deps, storage } = setup();
    const text = "Isolation check: workspace A's only chunk.";
    const { key, source } = await addSource(a, storage, { content: text });
    await ingestObject({ objectKey: key, attempt: 1 }, deps);

    const query = { embedding: fakeVector(text), minSimilarity: 0, limit: 50 };
    const inA = await a.db.chunks.search(query);
    expect(inA[0]).toMatchObject({ sourceId: source.id, text });
    expect(await b.db.chunk.count({ where: { sourceId: source.id } })).toBe(0);
    const inB = await b.db.chunks.search(query);
    expect(inB.some((match) => match.sourceId === source.id)).toBe(false);
  });

  it("ignores a key whose workspace segment doesn't match its row", async () => {
    const { deps, storage, publisher } = setup();
    // A row in A pointing at a key minted for B.
    const { key, source } = await addSource(a, storage, {
      content: LONG_TEXT,
      keyWorkspaceId: b.id,
    });

    const result = await ingestObject(
      { objectKey: key, attempt: RETRY.rowMissing.maxAttempts },
      deps,
    );

    expect(result.outcome).toBe("row-missing");
    expect((await sourceOf(a, source.id)).status).toBe("processing");
    expect(await a.db.chunk.count({ where: { sourceId: source.id } })).toBe(0);
    expect(await b.db.chunk.count()).toBe(0);
    expect(publisher.events).toHaveLength(0);
  });
});

/** A trigger delivery after `previous` earlier attempts. */
function trigger(key: string, previous: number): Request {
  return new Request("https://ingest.example.test/", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Neon-Trigger-Invocation-Id": randomUUID(),
    },
    body: JSON.stringify({
      version: 1,
      invocation_id: randomUUID(),
      trigger: {
        type: "storage_object_created",
        id: "t",
        name: "knowledge-object-created",
      },
      data: { bucket_name: "uploads", object_key: key },
      previous_attempts: Array.from({ length: previous }, () => ({
        status_code: 503,
        timestamp: new Date().toISOString(),
      })),
      previous_attempts_omitted: 0,
    }),
  });
}
