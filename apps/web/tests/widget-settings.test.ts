/**
 * Widget settings, allowed domains and agent avatar procedures
 * (`dashboard.settings`, `dashboard.domains`, `dashboard.avatar`), against the
 * real Development database as the app role. Storage is an in-memory fake
 * injected through the oRPC context, the same field the route handlers fill
 * with the S3 implementation.
 *
 * User IDs are unique per run; afterAll deletes every workspace created here
 * (members and allowed domains go with them through ON DELETE CASCADE).
 */
import { randomUUID } from "node:crypto";

import { WIDGET_LIMITS } from "@marshal-desk/contract";
import { createWorkspaceDb } from "@marshal-desk/db";
import { createRouterClient, ORPCError } from "@orpc/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type {
  AvatarStorage,
  InitialContext,
  Session,
  StoredObject,
} from "@/server/context";
import { disabledPublisher } from "@/server/realtime/publish";
import { router } from "@/server/router";
import {
  createS3AvatarStorage,
  createS3KnowledgeStorage,
} from "@/server/storage";

/** Knowledge storage is not used here; any bucket call fails as unconfigured. */
const unconfiguredKnowledgeStorage = createS3KnowledgeStorage({});

const runId = randomUUID().slice(0, 8);
const createdWorkspaceIds = new Set<string>();
const ENDPOINT = "https://storage.example.test";

// ---------------------------------------------------------------------------
// Fake storage

type FakeObject = StoredObject & { bytes: Uint8Array };

class FakeStorage implements AvatarStorage {
  objects = new Map<string, FakeObject>();
  /** Every call that reached the bucket, in order. */
  calls: Array<[string, string]> = [];

  async presignPut(input: { key: string; contentType: string; size: number }) {
    this.calls.push(["presignPut", input.key]);
    return {
      url: `${ENDPOINT}/upload/${input.key}?signed`,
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
  async delete(key: string) {
    this.calls.push(["delete", key]);
    this.objects.delete(key);
  }
  publicUrl(key: string) {
    return `${ENDPOINT}/user-profile-images/${key}`;
  }

  put(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    size = bytes.length,
  ) {
    this.objects.set(key, { bytes, contentType, size });
  }
}

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d,
]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const WEBP = new TextEncoder().encode("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ");

// ---------------------------------------------------------------------------
// Helpers

function userId(label: string) {
  return `settings-test-${runId}-${label}`;
}

function session(label: string): Session {
  return {
    user: {
      id: userId(label),
      name: `Owner ${label}`,
      email: `${label}-${runId}@example.test`,
      emailVerified: true,
    },
  };
}

function clientFor(
  current: Session | null,
  storage: AvatarStorage = new FakeStorage(),
) {
  const context: InitialContext = {
    getSession: async () => current,
    storage,
    knowledgeStorage: unconfiguredKnowledgeStorage,
    publisher: disabledPublisher,
    defer: () => {},
  };
  return createRouterClient(router, { context });
}

async function onboard(label: string) {
  const workspace = await clientFor(session(label)).onboarding.createWorkspace({
    name: `Settings ${label}`,
  });
  createdWorkspaceIds.add(workspace.id);
  return workspace;
}

async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ORPCError);
  expect((error as ORPCError<string, unknown>).code).toBe(code);
}

/** Calls a procedure with input its type wouldn't allow (smuggled or invalid fields). */
function loose<T>(fn: (input: T) => Promise<unknown>) {
  return fn as unknown as (input: unknown) => Promise<unknown>;
}

function avatarKey(workspaceId: string, extension = "png") {
  return `avatars/${workspaceId}/${randomUUID()}.${extension}`;
}

afterAll(async () => {
  for (const id of createdWorkspaceIds) {
    await createWorkspaceDb(id).workspace.deleteMany({});
  }
});

// ---------------------------------------------------------------------------

describe("authentication", () => {
  it("rejects every new procedure without a session", async () => {
    const client = clientFor(null);
    await expectCode(client.dashboard.settings.get(), "UNAUTHORIZED");
    await expectCode(
      client.dashboard.settings.update({ agentName: "Nope" }),
      "UNAUTHORIZED",
    );
    await expectCode(
      client.dashboard.domains.add({ domain: "example.com" }),
      "UNAUTHORIZED",
    );
    await expectCode(
      client.dashboard.domains.remove({ domain: "example.com" }),
      "UNAUTHORIZED",
    );
    await expectCode(
      client.dashboard.avatar.presign({ contentType: "image/png", size: 10 }),
      "UNAUTHORIZED",
    );
    await expectCode(
      client.dashboard.avatar.confirm({ key: "avatars/x/y.png" }),
      "UNAUTHORIZED",
    );
    await expectCode(client.dashboard.avatar.remove(), "UNAUTHORIZED");
  });

  it("answers NO_WORKSPACE without membership", async () => {
    await expectCode(
      clientFor(session("nobody")).dashboard.settings.get(),
      "NO_WORKSPACE",
    );
  });
});

describe("settings", () => {
  let workspace: { id: string; name: string };
  const client = () => clientFor(session("settings")).dashboard.settings;

  beforeAll(async () => {
    workspace = await onboard("settings");
  });

  it("returns the defaults of a new workspace", async () => {
    const settings = await client().get();
    const row = await createWorkspaceDb(workspace.id).workspace.findUnique({
      where: { id: workspace.id },
    });
    expect(settings).toEqual({
      agentName: row!.agentName,
      greeting: row!.greeting,
      color: "blue",
      position: "bottom-right",
      agentEnabled: true,
      // The switch is on, but there is no Ready knowledge source yet.
      agentOn: false,
      avatarUrl: null,
      widgetKey: row!.widgetKey,
      allowedDomains: [],
    });
    expect(settings.agentName.length).toBeGreaterThan(0);
  });

  it("updates only the fields in the patch", async () => {
    const before = await client().get();
    const after = await client().update({ color: "violet" });
    expect(after).toEqual({ ...before, color: "violet" });

    const next = await client().update({
      agentName: "  Ava  ",
      greeting: "Hello!\nHow can I help?",
      position: "bottom-left",
      agentEnabled: false,
    });
    expect(next).toEqual({
      ...after,
      agentName: "Ava",
      greeting: "Hello!\nHow can I help?",
      position: "bottom-left",
      agentEnabled: false,
    });
    expect(await client().get()).toEqual(next);

    const row = await createWorkspaceDb(workspace.id).workspace.findUnique({
      where: { id: workspace.id },
      select: { widgetPosition: true },
    });
    expect(row?.widgetPosition).toBe("bottom_left");
  });

  it.each([
    ["an empty agent name", { agentName: "" }],
    ["a blank agent name", { agentName: "   " }],
    [
      "a long agent name",
      { agentName: "x".repeat(WIDGET_LIMITS.agentName + 1) },
    ],
    ["a control character in the name", { agentName: "Ava\u0007" }],
    ["a newline in the name", { agentName: "Ava\nBot" }],
    ["an empty greeting", { greeting: "" }],
    ["a blank greeting", { greeting: " \n " }],
    ["a long greeting", { greeting: "x".repeat(WIDGET_LIMITS.greeting + 1) }],
    ["an unknown color", { color: "teal" }],
    ["an unknown position", { position: "top-left" }],
    ["the database position spelling", { position: "bottom_left" }],
    ["a non-boolean switch", { agentEnabled: "yes" }],
    ["an empty patch", {}],
  ])("refuses %s with BAD_REQUEST and saves nothing", async (_label, patch) => {
    const before = await client().get();
    await expectCode(loose(client().update)(patch), "BAD_REQUEST");
    expect(await client().get()).toEqual(before);
  });

  it("refuses a whole patch when one field is invalid", async () => {
    const before = await client().get();
    await expectCode(
      loose(client().update)({ agentName: "Valid", color: "teal" }),
      "BAD_REQUEST",
    );
    expect(await client().get()).toEqual(before);
  });

  it("does not let a patch change the widget key", async () => {
    const before = await client().get();
    const after = await loose(client().update)({
      agentName: "Keyed",
      widgetKey: "attacker-chosen-key",
    });
    expect(after).toMatchObject({
      agentName: "Keyed",
      widgetKey: before.widgetKey,
    });
  });
});

describe("domains", () => {
  const client = () => clientFor(session("domains")).dashboard.domains;

  beforeAll(async () => {
    await onboard("domains");
  });

  beforeEach(async () => {
    const { allowedDomains } = await clientFor(
      session("domains"),
    ).dashboard.settings.get();
    for (const domain of allowedDomains) await client().remove({ domain });
  });

  it("normalizes and lists domains oldest first", async () => {
    await client().add({ domain: "https://Example.com/pricing" });
    await client().add({ domain: "shop.example.com:8080" });
    const settings = await client().add({ domain: "münchen.de." });
    expect(settings.allowedDomains).toEqual([
      "example.com",
      "shop.example.com",
      "xn--mnchen-3ya.de",
    ]);
  });

  it("refuses invalid domains", async () => {
    for (const domain of [
      "not a domain",
      "*.example.com",
      "user@example.com",
      "192.168.0.1",
      "example",
      "example.com;script-src",
      "ftp://example.com",
    ]) {
      await expectCode(client().add({ domain }), "INVALID_DOMAIN");
    }
    await expectCode(client().add({ domain: "  " }), "BAD_REQUEST");
  });

  it("refuses duplicates, including other spellings", async () => {
    await client().add({ domain: "example.com" });
    await expectCode(client().add({ domain: "example.com" }), "DOMAIN_EXISTS");
    await expectCode(
      client().add({ domain: "HTTPS://EXAMPLE.COM/x" }),
      "DOMAIN_EXISTS",
    );
  });

  it("answers DOMAIN_EXISTS under concurrent adds of one domain", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () => client().add({ domain: "race.example" })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const result of results) {
      if (result.status === "rejected") {
        expect((result.reason as ORPCError<string, unknown>).code).toBe(
          "DOMAIN_EXISTS",
        );
      }
    }
  });

  it("treats localhost as always allowed", async () => {
    await expectCode(client().add({ domain: "localhost" }), "DOMAIN_EXISTS");
    await expectCode(
      client().add({ domain: "http://localhost:3000" }),
      "DOMAIN_EXISTS",
    );
    const settings = await client().remove({ domain: "localhost" });
    expect(settings.allowedDomains).toEqual([]);
  });

  it(`caps the list at ${WIDGET_LIMITS.allowedDomains}`, async () => {
    for (let i = 0; i < WIDGET_LIMITS.allowedDomains; i++) {
      await client().add({ domain: `site${i}.example` });
    }
    await expectCode(
      client().add({ domain: "one-more.example" }),
      "DOMAIN_LIMIT",
    );
    // A duplicate is still reported as a duplicate at the cap.
    await expectCode(
      client().add({ domain: "site0.example" }),
      "DOMAIN_EXISTS",
    );
  });

  it("removes a domain by any spelling, and ignores unknown ones", async () => {
    await client().add({ domain: "a.example" });
    await client().add({ domain: "b.example" });
    let settings = await client().remove({ domain: "https://A.example/x" });
    expect(settings.allowedDomains).toEqual(["b.example"]);
    settings = await client().remove({ domain: "missing.example" });
    expect(settings.allowedDomains).toEqual(["b.example"]);
    settings = await client().remove({ domain: "not a domain" });
    expect(settings.allowedDomains).toEqual(["b.example"]);
  });
});

describe("avatar", () => {
  let workspace: { id: string; name: string };
  let storage: FakeStorage;
  const client = () => clientFor(session("avatar"), storage).dashboard.avatar;

  beforeAll(async () => {
    workspace = await onboard("avatar");
  });

  beforeEach(async () => {
    storage = new FakeStorage();
    await createWorkspaceDb(workspace.id).workspace.update({
      where: { id: workspace.id },
      data: { agentAvatarKey: null },
    });
  });

  it("presigns a key under the workspace prefix with the right extension", async () => {
    for (const [contentType, extension] of [
      ["image/png", "png"],
      ["image/jpeg", "jpg"],
      ["image/webp", "webp"],
    ] as const) {
      const result = await client().presign({ contentType, size: 1000 });
      expect(result.key).toMatch(
        new RegExp(`^avatars/${workspace.id}/[0-9a-f-]{36}\\.${extension}$`),
      );
      expect(result.uploadUrl).toContain(result.key);
    }
  });

  it("refuses to presign other types and oversized files", async () => {
    await expectCode(
      loose(client().presign)({ contentType: "image/gif", size: 10 }),
      "BAD_REQUEST",
    );
    await expectCode(
      loose(client().presign)({ contentType: "image/svg+xml", size: 10 }),
      "BAD_REQUEST",
    );
    await expectCode(
      client().presign({
        contentType: "image/png",
        size: WIDGET_LIMITS.avatarBytes + 1,
      }),
      "BAD_REQUEST",
    );
    await expectCode(
      client().presign({ contentType: "image/png", size: 0 }),
      "BAD_REQUEST",
    );
    expect(storage.calls).toEqual([]);
  });

  it.each([
    ["png", PNG, "image/png"],
    ["jpg", JPEG, "image/jpeg"],
    ["webp", WEBP, "image/webp"],
  ] as const)(
    "confirms a valid %s and returns its public URL",
    async (extension, bytes, contentType) => {
      const key = avatarKey(workspace.id, extension);
      storage.put(key, bytes, contentType);
      const settings = await client().confirm({ key });
      expect(settings.avatarUrl).toBe(`${ENDPOINT}/user-profile-images/${key}`);
      expect(storage.objects.has(key)).toBe(true);
    },
  );

  it("deletes the previous avatar after confirming a new one", async () => {
    const first = avatarKey(workspace.id);
    const second = avatarKey(workspace.id);
    storage.put(first, PNG, "image/png");
    storage.put(second, PNG, "image/png");

    await client().confirm({ key: first });
    const settings = await client().confirm({ key: second });
    expect(settings.avatarUrl).toContain(second);
    expect(storage.objects.has(first)).toBe(false);
    expect(storage.objects.has(second)).toBe(true);
  });

  it("keeps the object when the same key is confirmed twice", async () => {
    const key = avatarKey(workspace.id);
    storage.put(key, PNG, "image/png");
    await client().confirm({ key });
    const settings = await client().confirm({ key });
    expect(settings.avatarUrl).toContain(key);
    expect(storage.objects.has(key)).toBe(true);
    expect(storage.calls.filter(([op]) => op === "delete")).toEqual([]);
  });

  it.each([
    ["another workspace's prefix", () => avatarKey(randomUUID())],
    ["path traversal", () => `avatars/${workspace.id}/../${randomUUID()}.png`],
    [
      "traversal into another workspace",
      () => `avatars/${workspace.id}/../${randomUUID()}/${randomUUID()}.png`,
    ],
    ["a wrong extension", () => avatarKey(workspace.id, "gif")],
    ["an uppercase extension", () => avatarKey(workspace.id, "PNG")],
    ["a jpeg extension spelling", () => avatarKey(workspace.id, "jpeg")],
    ["a non-UUID name", () => `avatars/${workspace.id}/avatar.png`],
    ["a nested path", () => `avatars/${workspace.id}/x/${randomUUID()}.png`],
    ["a leading slash", () => `/${avatarKey(workspace.id)}`],
    ["a trailing newline", () => `${avatarKey(workspace.id)}\n`],
    [
      "another bucket path",
      () => `uploads/${workspace.id}/${randomUUID()}.png`,
    ],
  ])("refuses %s without touching storage", async (_label, makeKey) => {
    const key = makeKey();
    storage.put(key, PNG, "image/png");
    await expectCode(client().confirm({ key }), "INVALID_AVATAR");
    expect(storage.calls).toEqual([]);
    expect(storage.objects.has(key)).toBe(true);
    expect(
      (await clientFor(session("avatar"), storage).dashboard.settings.get())
        .avatarUrl,
    ).toBeNull();
  });

  it("refuses a key that was never uploaded", async () => {
    await expectCode(
      client().confirm({ key: avatarKey(workspace.id) }),
      "INVALID_AVATAR",
    );
  });

  it.each([
    [
      "an oversized object",
      (key: string) =>
        storage.put(key, PNG, "image/png", WIDGET_LIMITS.avatarBytes + 1),
    ],
    [
      "an empty object",
      (key: string) => storage.put(key, new Uint8Array(), "image/png"),
    ],
    [
      "a wrong content type",
      (key: string) => storage.put(key, PNG, "image/jpeg"),
    ],
    ["an SVG", (key: string) => storage.put(key, PNG, "image/svg+xml")],
    [
      "a missing content type",
      (key: string) =>
        storage.objects.set(key, {
          bytes: PNG,
          size: PNG.length,
          contentType: null,
        }),
    ],
    ["bad magic bytes", (key: string) => storage.put(key, JPEG, "image/png")],
    [
      "HTML posing as a PNG",
      (key: string) =>
        storage.put(
          key,
          new TextEncoder().encode("<html><script>"),
          "image/png",
        ),
    ],
  ])("refuses %s and deletes the object", async (_label, upload) => {
    const key = avatarKey(workspace.id);
    upload(key);
    await expectCode(client().confirm({ key }), "INVALID_AVATAR");
    expect(storage.objects.has(key)).toBe(false);
    expect(
      (await clientFor(session("avatar"), storage).dashboard.settings.get())
        .avatarUrl,
    ).toBeNull();
  });

  it("refuses bad WebP magic bytes", async () => {
    const key = avatarKey(workspace.id, "webp");
    storage.put(
      key,
      new TextEncoder().encode("RIFF\u0000\u0000\u0000\u0000WAVEfmt "),
      "image/webp",
    );
    await expectCode(client().confirm({ key }), "INVALID_AVATAR");
    expect(storage.objects.has(key)).toBe(false);
  });

  it("removes the avatar and deletes its object", async () => {
    const key = avatarKey(workspace.id);
    storage.put(key, PNG, "image/png");
    await client().confirm({ key });
    const settings = await client().remove();
    expect(settings.avatarUrl).toBeNull();
    expect(storage.objects.has(key)).toBe(false);
    // Removing again is a no-op.
    expect((await client().remove()).avatarUrl).toBeNull();
  });

  it("answers STORAGE_UNAVAILABLE when storage isn't configured", async () => {
    const unconfigured = createS3AvatarStorage({});
    const avatar = clientFor(session("avatar"), unconfigured).dashboard;
    await expectCode(
      avatar.avatar.presign({ contentType: "image/png", size: 10 }),
      "STORAGE_UNAVAILABLE",
    );
    await expectCode(
      avatar.avatar.confirm({ key: avatarKey(workspace.id) }),
      "STORAGE_UNAVAILABLE",
    );
    // The rest still works without storage.
    expect((await avatar.settings.get()).avatarUrl).toBeNull();
    expect((await avatar.avatar.remove()).avatarUrl).toBeNull();
  });
});

describe("S3 avatar storage", () => {
  // Presigning is local: dummy credentials, no request leaves the process.
  const storage = createS3AvatarStorage({
    AWS_ENDPOINT_URL_S3: "https://s3.storage.example.test/",
    AWS_REGION: "us-east-1",
    AWS_ACCESS_KEY_ID: "test-access-key",
    AWS_SECRET_ACCESS_KEY: "test-secret-key",
  });

  it("presigns a path-style PUT that signs the type and exact size", async () => {
    const key = "avatars/workspace-id/avatar.png";
    const { url, headers } = await storage.presignPut({
      key,
      contentType: "image/png",
      size: 1234,
    });
    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://s3.storage.example.test");
    expect(parsed.pathname).toBe(`/user-profile-images/${key}`);
    expect(parsed.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(parsed.searchParams.get("X-Amz-SignedHeaders")?.split(";")).toEqual(
      expect.arrayContaining(["content-length", "content-type"]),
    );
    expect(headers).toEqual({
      "Content-Type": "image/png",
      "Content-Length": "1234",
    });
  });

  it("builds path-style public URLs", () => {
    expect(storage.publicUrl("avatars/w/a b.png")).toBe(
      "https://s3.storage.example.test/user-profile-images/avatars/w/a%20b.png",
    );
  });
});

describe("workspace isolation", () => {
  let a: { id: string; name: string };
  let b: { id: string; name: string };
  let storage: FakeStorage;
  const as = (label: "a" | "b") => clientFor(session(`iso-${label}`), storage);

  beforeAll(async () => {
    a = await onboard("iso-a");
    b = await onboard("iso-b");
  });

  beforeEach(() => {
    storage = new FakeStorage();
  });

  it("settings: each owner reads and changes only their own", async () => {
    const bBefore = await as("b").dashboard.settings.get();
    const aAfter = await as("a").dashboard.settings.update({
      agentName: "Agent A",
      color: "red",
    });
    expect(aAfter.agentName).toBe("Agent A");
    expect(aAfter.widgetKey).not.toBe(bBefore.widgetKey);
    expect(await as("b").dashboard.settings.get()).toEqual(bBefore);
  });

  it("settings: a smuggled workspaceId is ignored", async () => {
    await as("a").dashboard.settings.update({ agentName: "Agent A" });
    const bBefore = await as("b").dashboard.settings.get();
    const read = await loose(as("a").dashboard.settings.get)({
      workspaceId: b.id,
    });
    expect(read).toMatchObject({ agentName: "Agent A" });
    expect((read as { widgetKey: string }).widgetKey).not.toBe(
      bBefore.widgetKey,
    );

    await loose(as("a").dashboard.settings.update)({
      workspaceId: b.id,
      agentName: "Hijacked",
    });
    expect(await as("b").dashboard.settings.get()).toEqual(bBefore);
    expect((await as("a").dashboard.settings.get()).agentName).toBe("Hijacked");
  });

  it("domains: lists stay separate and removal can't reach the other", async () => {
    await as("b").dashboard.domains.add({ domain: "b-only.example" });
    const aSettings = await loose(as("a").dashboard.domains.add)({
      domain: "a-only.example",
      workspaceId: b.id,
    });
    expect((aSettings as { allowedDomains: string[] }).allowedDomains).toEqual([
      "a-only.example",
    ]);

    // A can add the same hostname B has: uniqueness is per workspace.
    await as("a").dashboard.domains.add({ domain: "b-only.example" });
    await as("a").dashboard.domains.remove({ domain: "b-only.example" });
    await loose(as("a").dashboard.domains.remove)({
      domain: "b-only.example",
      workspaceId: b.id,
    });

    expect((await as("b").dashboard.settings.get()).allowedDomains).toEqual([
      "b-only.example",
    ]);
    expect((await as("a").dashboard.settings.get()).allowedDomains).toEqual([
      "a-only.example",
    ]);
  });

  it("avatar: presign keys are under the caller's workspace, whatever the input says", async () => {
    const result = await loose(as("a").dashboard.avatar.presign)({
      contentType: "image/png",
      size: 100,
      workspaceId: b.id,
    });
    expect((result as { key: string }).key.startsWith(`avatars/${a.id}/`)).toBe(
      true,
    );
  });

  it("avatar: A cannot claim, delete or replace B's avatar", async () => {
    const bKey = avatarKey(b.id);
    storage.put(bKey, PNG, "image/png");
    await as("b").dashboard.avatar.confirm({ key: bKey });
    storage.calls = [];

    await expectCode(
      as("a").dashboard.avatar.confirm({ key: bKey }),
      "INVALID_AVATAR",
    );
    await expectCode(
      loose(as("a").dashboard.avatar.confirm)({ key: bKey, workspaceId: b.id }),
      "INVALID_AVATAR",
    );
    expect(storage.calls).toEqual([]);

    // A setting and removing their own avatar leaves B's alone.
    const aKey = avatarKey(a.id);
    storage.put(aKey, PNG, "image/png");
    await as("a").dashboard.avatar.confirm({ key: aKey });
    await loose(as("a").dashboard.avatar.remove)({ workspaceId: b.id });

    expect(storage.objects.has(bKey)).toBe(true);
    expect(storage.objects.has(aKey)).toBe(false);
    expect((await as("b").dashboard.settings.get()).avatarUrl).toContain(bKey);
    expect((await as("a").dashboard.settings.get()).avatarUrl).toBeNull();
  });
});
