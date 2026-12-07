import { randomUUID } from "node:crypto";

import { disabledPublisher } from "@marshal-desk/shared";
import { describe, expect, it, vi } from "vitest";

import {
  attemptNumber,
  createHandler,
  triggerEnvelopeSchema,
} from "../src/handler";
import type { IngestDeps } from "../src/ingest";

function fakeDeps() {
  const lookup = vi.fn<IngestDeps["lookup"]>(async () => null);
  const get = vi.fn<IngestDeps["storage"]["get"]>(async () => null);
  const head = vi.fn<IngestDeps["storage"]["head"]>(async () => false);
  const deps: IngestDeps = {
    lookup,
    openDb: () => {
      throw new Error("not used");
    },
    storage: { get, head },
    embed: async () => [],
    publisher: disabledPublisher,
    now: () => new Date(),
  };
  return { deps, lookup, get, head };
}

const workspaceId = randomUUID();
const KEY = `knowledge/${workspaceId}/${randomUUID()}.txt`;

function request(
  body: unknown,
  {
    header = true,
    method = "POST",
  }: { header?: boolean; method?: string } = {},
) {
  return new Request("https://ingest.example.test/", {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(header ? { "X-Neon-Trigger-Invocation-Id": "inv-1" } : {}),
    },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });
}

const envelope = (bucket = "uploads", key = KEY) => ({
  version: 1,
  invocation_id: "inv-1",
  trigger: { type: "storage_object_created", id: "t", name: "n" },
  data: { bucket_name: bucket, object_key: key },
  previous_attempts: [],
  previous_attempts_omitted: 0,
});

describe("handler", () => {
  it("rejects a request without the invocation header with 403", async () => {
    const { deps, lookup } = fakeDeps();
    const handle = createHandler(
      () => deps,
      () => {},
    );
    const response = await handle(request(envelope(), { header: false }));
    expect(response.status).toBe(403);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("rejects other methods with 405", async () => {
    const { deps } = fakeDeps();
    const handle = createHandler(
      () => deps,
      () => {},
    );
    expect((await handle(request(null, { method: "GET" }))).status).toBe(405);
  });

  it("rejects a body that isn't a trigger envelope with 400", async () => {
    const { deps, lookup } = fakeDeps();
    const handle = createHandler(
      () => deps,
      () => {},
    );
    expect((await handle(request({ data: {} }))).status).toBe(400);
    const notJson = new Request("https://ingest.example.test/", {
      method: "POST",
      headers: { "X-Neon-Trigger-Invocation-Id": "inv-1" },
      body: "{",
    });
    expect((await handle(notJson)).status).toBe(400);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("ignores other buckets, other prefixes and malformed keys", async () => {
    const { deps, lookup } = fakeDeps();
    const handle = createHandler(
      () => deps,
      () => {},
    );
    for (const body of [
      envelope("user-profile-images"),
      envelope("uploads", `attachments/${randomUUID()}.txt`),
      envelope("uploads", `knowledge/${workspaceId}/notes.exe`),
    ]) {
      const response = await handle(request(body));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ outcome: "ignored" });
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("delegates a correct envelope to ingestion and logs one JSON line", async () => {
    const { deps, lookup, get, head } = fakeDeps();
    const lines: string[] = [];
    const handle = createHandler(
      () => deps,
      (line) => lines.push(line),
    );
    const response = await handle(request(envelope()));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: "object-gone" });
    expect(lookup).toHaveBeenCalledWith(KEY);
    // The row-missing existence check doesn't download the object.
    expect(head).toHaveBeenCalledWith(KEY);
    expect(get).not.toHaveBeenCalled();
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      invocationId: "inv-1",
      attempt: 1,
      outcome: "object-gone",
    });
  });

  it("answers 503 with Retry-After for an unexpected error so the trigger retries", async () => {
    const { deps, lookup } = fakeDeps();
    lookup.mockRejectedValueOnce(new Error("database down"));
    const lines: string[] = [];
    const handle = createHandler(
      () => deps,
      (line) => lines.push(line),
    );
    const response = await handle(request(envelope()));
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(lines[0]).not.toContain("database down");
  });

  it("counts omitted attempts", () => {
    const parsed = triggerEnvelopeSchema.parse({
      ...envelope(),
      previous_attempts: [{ status_code: 503 }],
      previous_attempts_omitted: 4,
    });
    expect(attemptNumber(parsed)).toBe(6);
  });
});
