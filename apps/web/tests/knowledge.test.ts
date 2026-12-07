/**
 * Knowledge base procedures (`dashboard.knowledge`), against the real
 * Development database as the app role, with an in-memory fake of the
 * `uploads` bucket injected through the oRPC context.
 *
 * User IDs are unique per run; afterAll deletes every workspace created here
 * (knowledge sources go with them through ON DELETE CASCADE).
 */
import { randomUUID } from "node:crypto";

import { KNOWLEDGE_LIMITS } from "@marshal-desk/contract";
import { createWorkspaceDb } from "@marshal-desk/db";
import { createRouterClient, ORPCError } from "@orpc/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type {
  InitialContext,
  KnowledgeStorage,
  Session,
  StoredObject,
} from "@/server/context";
import { disabledPublisher } from "@/server/realtime/publish";
import { router } from "@/server/router";
import { createS3AvatarStorage } from "@/server/storage";

const runId = randomUUID().slice(0, 8);
const createdWorkspaceIds = new Set<string>();

// ---------------------------------------------------------------------------
// Fake storage

type FakeObject = StoredObject & { bytes: Uint8Array };

class FakeKnowledgeStorage implements KnowledgeStorage {
  objects = new Map<string, FakeObject>();
  calls: Array<[string, string]> = [];

  async presignPut(input: { key: string; contentType: string; size: number }) {
    this.calls.push(["presignPut", input.key]);
    return {
      url: `https://storage.example.test/uploads/${input.key}?signed`,
      headers: { "Content-Type": input.contentType },
    };
  }
  async head(key: string) {
    this.calls.push(["head", key]);
    const object = this.objects.get(key);
    return object
      ? { size: object.size, contentType: object.contentType }
      : null;
  }
  async readPrefix(key: string, bytes: number) {
    this.calls.push(["readPrefix", key]);
    return this.objects.get(key)?.bytes.subarray(0, bytes) ?? new Uint8Array();
  }
  async putText(key: string, text: string) {
    this.calls.push(["putText", key]);
    const bytes = new TextEncoder().encode(text);
    this.objects.set(key, {
      bytes,
      size: bytes.length,
      contentType: "text/plain; charset=utf-8",
    });
  }
  async getText(key: string) {
    this.calls.push(["getText", key]);
    const object = this.objects.get(key);
    return object ? new TextDecoder().decode(object.bytes) : null;
  }
  async delete(key: string) {
    this.calls.push(["delete", key]);
    this.objects.delete(key);
  }

  /** What the browser's PUT would leave in the bucket. */
  upload(key: string, bytes: Uint8Array, contentType: string) {
    this.objects.set(key, { bytes, contentType, size: bytes.length });
  }
}

const PDF = new TextEncoder().encode("%PDF-1.7\n%âãÏÓ\n1 0 obj");
const MARKDOWN = new TextEncoder().encode("# Shipping\n\nTwo working days.");

// ---------------------------------------------------------------------------
// Helpers

function session(label: string): Session {
  return {
    user: {
      id: `knowledge-test-${runId}-${label}`,
      name: `Owner ${label}`,
      email: `${label}-${runId}@example.test`,
      emailVerified: true,
    },
  };
}

function clientFor(current: Session | null, storage: KnowledgeStorage) {
  const context: InitialContext = {
    getSession: async () => current,
    storage: createS3AvatarStorage({}),
    knowledgeStorage: storage,
    publisher: disabledPublisher,
    defer: () => {},
  };
  return createRouterClient(router, { context });
}

async function onboard(label: string) {
  const storage = new FakeKnowledgeStorage();
  const client = clientFor(session(label), storage);
  const workspace = await client.onboarding.createWorkspace({
    name: `Knowledge ${label}`,
  });
  createdWorkspaceIds.add(workspace.id);
  return { workspace, client, storage };
}

async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ORPCError);
  expect((error as ORPCError<string, unknown>).code).toBe(code);
}

type Owner = Awaited<ReturnType<typeof onboard>>;

/** presign → (browser PUT) → confirm, as the dashboard does it. */
async function uploadFile(
  owner: Owner,
  fileName: string,
  bytes: Uint8Array,
  contentType: string,
) {
  const { key } = await owner.client.dashboard.knowledge.presignFile({
    fileName,
    size: bytes.length,
  });
  owner.storage.upload(key, bytes, contentType);
  const source = await owner.client.dashboard.knowledge.confirmFile({
    key,
    fileName,
  });
  return { key, source };
}

afterAll(async () => {
  for (const id of createdWorkspaceIds) {
    await createWorkspaceDb(id).workspace.deleteMany({});
  }
});

// ---------------------------------------------------------------------------

describe("authentication", () => {
  it("rejects every knowledge procedure without a session", async () => {
    const storage = new FakeKnowledgeStorage();
    const client = clientFor(null, storage);
    const id = randomUUID();
    await expectCode(client.dashboard.knowledge.list(), "UNAUTHORIZED");
    await expectCode(
      client.dashboard.knowledge.presignFile({ fileName: "a.pdf", size: 1 }),
      "UNAUTHORIZED",
    );
    await expectCode(
      client.dashboard.knowledge.confirmFile({ key: "k", fileName: "a.pdf" }),
      "UNAUTHORIZED",
    );
    await expectCode(
      client.dashboard.knowledge.createText({ title: "T", text: "x" }),
      "UNAUTHORIZED",
    );
    await expectCode(
      client.dashboard.knowledge.getText({ id }),
      "UNAUTHORIZED",
    );
    await expectCode(
      client.dashboard.knowledge.updateText({ id, title: "T", text: "x" }),
      "UNAUTHORIZED",
    );
    await expectCode(client.dashboard.knowledge.remove({ id }), "UNAUTHORIZED");
    expect(storage.calls).toEqual([]);
  });
});

describe("files", () => {
  let owner: Owner;
  beforeAll(async () => {
    owner = await onboard("files");
  });

  it("presigns a key under the workspace with the type from the extension", async () => {
    const result = await owner.client.dashboard.knowledge.presignFile({
      fileName: "Returns.MD",
      size: 100,
    });
    expect(result.key).toMatch(
      new RegExp(`^knowledge/${owner.workspace.id}/[0-9a-f-]{36}\\.md$`),
    );
    expect(result.headers["Content-Type"]).toBe("text/markdown");
  });

  it("refuses other file types, empty files and files over 10 MB", async () => {
    const presign = owner.client.dashboard.knowledge.presignFile;
    await expectCode(presign({ fileName: "a.docx", size: 1 }), "BAD_REQUEST");
    await expectCode(
      presign({ fileName: "noextension", size: 1 }),
      "BAD_REQUEST",
    );
    await expectCode(presign({ fileName: "a.pdf", size: 0 }), "BAD_REQUEST");
    await expectCode(
      presign({ fileName: "a.pdf", size: KNOWLEDGE_LIMITS.fileBytes + 1 }),
      "BAD_REQUEST",
    );
  });

  it("adds a confirmed upload as a Processing source that survives a fresh read", async () => {
    const { source } = await uploadFile(
      owner,
      "Guide.pdf",
      PDF,
      "application/pdf",
    );
    expect(source).toMatchObject({
      type: "file",
      title: "Guide.pdf",
      size: PDF.length,
      status: "processing",
      failureReason: null,
    });
    const listed = await owner.client.dashboard.knowledge.list();
    expect(listed.map((item) => item.id)).toContain(source.id);
  });

  it("returns the same source when the same upload is confirmed again", async () => {
    const { key, source } = await uploadFile(
      owner,
      "Twice.md",
      MARKDOWN,
      "text/markdown",
    );
    const again = await owner.client.dashboard.knowledge.confirmFile({
      key,
      fileName: "Twice.md",
    });
    expect(again.id).toBe(source.id);
  });

  it("replaces a file with the same name and deletes the old object", async () => {
    const first = await uploadFile(
      owner,
      "Prices.md",
      MARKDOWN,
      "text/markdown",
    );
    const bigger = new TextEncoder().encode("# Prices\n\nUpdated list.\n");
    const second = await uploadFile(
      owner,
      "Prices.md",
      bigger,
      "text/markdown",
    );
    expect(second.source.id).toBe(first.source.id);
    expect(second.source.size).toBe(bigger.length);
    expect(owner.storage.objects.has(first.key)).toBe(false);
    const listed = await owner.client.dashboard.knowledge.list();
    expect(listed.filter((item) => item.title === "Prices.md")).toHaveLength(1);
  });

  it("refuses and deletes an upload that isn't what it claims", async () => {
    const { key } = await owner.client.dashboard.knowledge.presignFile({
      fileName: "fake.pdf",
      size: MARKDOWN.length,
    });
    owner.storage.upload(key, MARKDOWN, "application/pdf");
    await expectCode(
      owner.client.dashboard.knowledge.confirmFile({
        key,
        fileName: "fake.pdf",
      }),
      "INVALID_FILE",
    );
    expect(owner.storage.objects.has(key)).toBe(false);
  });

  it("refuses a confirm whose name doesn't match the uploaded kind", async () => {
    const { key } = await owner.client.dashboard.knowledge.presignFile({
      fileName: "notes.txt",
      size: 4,
    });
    owner.storage.upload(key, new TextEncoder().encode("abcd"), "text/plain");
    await expectCode(
      owner.client.dashboard.knowledge.confirmFile({
        key,
        fileName: "notes.pdf",
      }),
      "INVALID_FILE",
    );
  });

  it("refuses a confirm when nothing was uploaded", async () => {
    const { key } = await owner.client.dashboard.knowledge.presignFile({
      fileName: "missing.txt",
      size: 4,
    });
    await expectCode(
      owner.client.dashboard.knowledge.confirmFile({
        key,
        fileName: "missing.txt",
      }),
      "INVALID_FILE",
    );
  });
});

describe("text sources", () => {
  let owner: Owner;
  beforeAll(async () => {
    owner = await onboard("texts");
  });

  it("creates, reads back, edits and deletes a text source", async () => {
    const created = await owner.client.dashboard.knowledge.createText({
      title: "  Opening hours ",
      text: "Mon–Fri 9–18.",
    });
    expect(created).toMatchObject({
      type: "text",
      title: "Opening hours",
      size: "Mon–Fri 9–18.".length,
      status: "processing",
    });
    expect(
      await owner.client.dashboard.knowledge.getText({ id: created.id }),
    ).toEqual({ title: "Opening hours", text: "Mon–Fri 9–18." });

    const keysBefore = [...owner.storage.objects.keys()];
    const edited = await owner.client.dashboard.knowledge.updateText({
      id: created.id,
      title: "Hours",
      text: "Mon–Sat 9–18.",
    });
    expect(edited).toMatchObject({ id: created.id, title: "Hours" });
    expect(
      await owner.client.dashboard.knowledge.getText({ id: created.id }),
    ).toEqual({ title: "Hours", text: "Mon–Sat 9–18." });
    // The edit wrote a new object and removed the old one.
    for (const key of keysBefore) {
      expect(owner.storage.objects.has(key)).toBe(false);
    }

    await owner.client.dashboard.knowledge.remove({ id: created.id });
    const listed = await owner.client.dashboard.knowledge.list();
    expect(listed.some((item) => item.id === created.id)).toBe(false);
    expect(owner.storage.objects.size).toBe(0);
    // Deleting again is fine.
    await owner.client.dashboard.knowledge.remove({ id: created.id });
  });

  it("renames without storing new content when only the title of a Ready source changes", async () => {
    const created = await owner.client.dashboard.knowledge.createText({
      title: "FAQ",
      text: "Answers.",
    });
    // As ingestion leaves it.
    await createWorkspaceDb(owner.workspace.id).knowledgeSource.update({
      where: { id: created.id },
      data: { status: "ready" },
    });
    owner.storage.calls = [];
    const renamed = await owner.client.dashboard.knowledge.updateText({
      id: created.id,
      title: "FAQ 2",
      text: "Answers.",
    });
    expect(renamed).toMatchObject({ title: "FAQ 2", status: "ready" });
    expect(owner.storage.calls).toEqual([]);
  });

  it("retries a Failed text source when it is saved with the same text", async () => {
    const created = await owner.client.dashboard.knowledge.createText({
      title: "Returns",
      text: "Thirty days.",
    });
    const db = createWorkspaceDb(owner.workspace.id);
    const before = await db.knowledgeSource.update({
      where: { id: created.id },
      data: { status: "failed", failureReason: "Couldn't index this source." },
    });
    owner.storage.calls = [];

    const saved = await owner.client.dashboard.knowledge.updateText({
      id: created.id,
      title: "Returns",
      text: "Thirty days.",
    });

    expect(saved).toMatchObject({ status: "processing", failureReason: null });
    const after = await db.knowledgeSource.findFirstOrThrow({
      where: { id: created.id },
    });
    // A new object under a new key re-triggers ingestion; the old one goes.
    expect(after.objectKey).not.toBe(before.objectKey);
    expect(owner.storage.objects.has(after.objectKey)).toBe(true);
    expect(owner.storage.objects.has(before.objectKey)).toBe(false);
    expect(owner.storage.calls.map(([call]) => call)).toEqual([
      "putText",
      "delete",
    ]);
  });

  it("validates title and text on the server", async () => {
    const create = owner.client.dashboard.knowledge.createText;
    await expectCode(create({ title: "  ", text: "x" }), "BAD_REQUEST");
    await expectCode(create({ title: "T", text: "   " }), "BAD_REQUEST");
    await expectCode(
      create({ title: "x".repeat(KNOWLEDGE_LIMITS.textTitle + 1), text: "x" }),
      "BAD_REQUEST",
    );
    await expectCode(
      create({ title: "T", text: "x".repeat(KNOWLEDGE_LIMITS.textChars + 1) }),
      "BAD_REQUEST",
    );
  });

  it("does not read a file source as a text source", async () => {
    const { source } = await uploadFile(
      owner,
      "Doc.md",
      MARKDOWN,
      "text/markdown",
    );
    await expectCode(
      owner.client.dashboard.knowledge.getText({ id: source.id }),
      "KNOWLEDGE_SOURCE_NOT_FOUND",
    );
  });
});

describe("workspace isolation", () => {
  let a: Owner;
  let b: Owner;
  let bText: { id: string };
  let bFile: { id: string };

  beforeAll(async () => {
    a = await onboard("iso-a");
    b = await onboard("iso-b");
    bText = await b.client.dashboard.knowledge.createText({
      title: "B secret",
      text: "B's text",
    });
    bFile = (await uploadFile(b, "B.pdf", PDF, "application/pdf")).source;
  });

  it("lists only the caller's sources", async () => {
    await a.client.dashboard.knowledge.createText({ title: "A", text: "a" });
    const listed = await a.client.dashboard.knowledge.list();
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.some((item) => item.id === bText.id)).toBe(false);
    expect(listed.some((item) => item.id === bFile.id)).toBe(false);
  });

  it("cannot read, edit or delete another workspace's source", async () => {
    await expectCode(
      a.client.dashboard.knowledge.getText({ id: bText.id }),
      "KNOWLEDGE_SOURCE_NOT_FOUND",
    );
    await expectCode(
      a.client.dashboard.knowledge.updateText({
        id: bText.id,
        title: "Hijacked",
        text: "nope",
      }),
      "KNOWLEDGE_SOURCE_NOT_FOUND",
    );
    await a.client.dashboard.knowledge.remove({ id: bText.id });
    await a.client.dashboard.knowledge.remove({ id: bFile.id });

    expect(
      await b.client.dashboard.knowledge.getText({ id: bText.id }),
    ).toEqual({ title: "B secret", text: "B's text" });
    const bList = await b.client.dashboard.knowledge.list();
    expect(bList.map((item) => item.id)).toEqual(
      expect.arrayContaining([bText.id, bFile.id]),
    );
    // A's calls never reached B's objects.
    expect(
      a.storage.calls.some(([, key]) => key.includes(b.workspace.id)),
    ).toBe(false);
  });

  it("refuses to confirm a key from another workspace without touching storage", async () => {
    const { key } = await b.client.dashboard.knowledge.presignFile({
      fileName: "b.txt",
      size: 3,
    });
    b.storage.upload(key, new TextEncoder().encode("bbb"), "text/plain");
    a.storage.calls = [];
    await expectCode(
      a.client.dashboard.knowledge.confirmFile({ key, fileName: "b.txt" }),
      "INVALID_FILE",
    );
    expect(a.storage.calls).toEqual([]);
  });

  it("ignores a smuggled workspaceId", async () => {
    const create = a.client.dashboard.knowledge.createText as unknown as (
      input: unknown,
    ) => Promise<{ id: string }>;
    const created = await create({
      title: "Smuggled",
      text: "x",
      workspaceId: b.workspace.id,
    });
    const bList = await b.client.dashboard.knowledge.list();
    expect(bList.some((item) => item.id === created.id)).toBe(false);
  });
});
