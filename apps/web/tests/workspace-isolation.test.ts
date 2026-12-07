/**
 * Workspace-isolation tests for the `onboarding` and `dashboard` procedure
 * groups (ADR 0005), against the real Development database as the app role.
 *
 * Sessions are injected, not faked at the HTTP layer: each test builds a
 * router client with `createRouterClient(router, { context })`, where
 * `context.getSession` returns a hand-made session (or null). The route
 * handlers pass the real Neon Auth reader through the same `getSession`
 * field, so the middleware under test is exactly the app's.
 *
 * User IDs are unique per run; afterAll deletes every workspace created here
 * (members go with them through ON DELETE CASCADE).
 */
import { randomUUID } from "node:crypto";

import {
  createWorkspaceDb,
  findMembershipByUserId,
  WorkspaceScopeError,
} from "@marshal-desk/db";
// Test-only, for the orphan check: finding workspaces nobody belongs to means
// looking across workspaces, which the scoped client exists to prevent.
// eslint-disable-next-line no-restricted-imports
import { createPrismaClient } from "@marshal-desk/db/unscoped";
import { createRouterClient, ORPCError } from "@orpc/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { AvatarStorage, InitialContext, Session } from "@/server/context";
import { disabledPublisher } from "@/server/realtime/publish";
import { router } from "@/server/router";
import { createS3KnowledgeStorage } from "@/server/storage";

/** Knowledge storage is not used here; any bucket call fails as unconfigured. */
const unconfiguredKnowledgeStorage = createS3KnowledgeStorage({});

const runId = randomUUID().slice(0, 8);

/** These groups never touch storage; any call is a test failure. */
const unusedStorage: AvatarStorage = {
  presignPut: () => Promise.reject(new Error("storage not expected")),
  head: () => Promise.reject(new Error("storage not expected")),
  readPrefix: () => Promise.reject(new Error("storage not expected")),
  delete: () => Promise.reject(new Error("storage not expected")),
  publicUrl: () => null,
};
const createdWorkspaceIds = new Set<string>();

function userId(label: string) {
  return `isolation-test-${runId}-${label}`;
}

function session(label: string, emailVerified = true): Session {
  return {
    user: {
      id: userId(label),
      name: `Owner ${label}`,
      email: `${label}-${runId}@example.test`,
      emailVerified,
    },
  };
}

/** A router client whose requests carry `current` as the session. */
function clientFor(current: Session | null) {
  const calls: Array<{ fresh?: boolean } | undefined> = [];
  const context: InitialContext = {
    getSession: async (options) => {
      calls.push(options);
      return current;
    },
    storage: unusedStorage,
    knowledgeStorage: unconfiguredKnowledgeStorage,
    publisher: disabledPublisher,
    defer: () => {},
  };
  return { client: createRouterClient(router, { context }), calls };
}

async function onboard(label: string, name = `Workspace ${label}`) {
  const workspace = await clientFor(
    session(label),
  ).client.onboarding.createWorkspace({ name });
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

let unscoped: ReturnType<typeof createPrismaClient> | undefined;

/** IDs of workspaces whose name starts with `prefix` and that have no member. */
async function findOrphanWorkspaces(prefix: string) {
  unscoped ??= createPrismaClient(process.env["DATABASE_URL"]!);
  const rows = await unscoped.workspace.findMany({
    where: { name: { startsWith: prefix }, members: { none: {} } },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

afterAll(async () => {
  for (const id of createdWorkspaceIds) {
    await createWorkspaceDb(id).workspace.deleteMany({});
  }
  await unscoped?.$disconnect();
});

describe("authentication", () => {
  it("rejects calls without a session in both groups", async () => {
    const { client } = clientFor(null);
    await expectCode(client.dashboard.workspace.get(), "UNAUTHORIZED");
    await expectCode(
      client.onboarding.createWorkspace({ name: "Nope" }),
      "UNAUTHORIZED",
    );
  });

  it("does not let an unverified session onboard", async () => {
    const { client } = clientFor(session("unverified", false));
    await expectCode(
      client.onboarding.createWorkspace({ name: "Nope" }),
      "EMAIL_NOT_VERIFIED",
    );
    expect(await findMembershipByUserId(userId("unverified"))).toBeNull();
  });

  it("does not let an unverified session into the dashboard", async () => {
    const { client } = clientFor(session("unverified", false));
    await expectCode(client.dashboard.workspace.get(), "EMAIL_NOT_VERIFIED");
  });

  it("reads a fresh session (not the cookie cache) when onboarding", async () => {
    const { client, calls } = clientFor(session("fresh"));
    createdWorkspaceIds.add(
      (await client.onboarding.createWorkspace({ name: "Fresh" })).id,
    );
    expect(calls).toEqual([{ fresh: true }]);
  });

  it("answers NO_WORKSPACE to a verified session without membership", async () => {
    const { client } = clientFor(session("no-workspace"));
    await expectCode(client.dashboard.workspace.get(), "NO_WORKSPACE");
  });
});

describe("onboarding", () => {
  it("creates exactly one workspace with the user as owner", async () => {
    const workspace = await onboard("single", "  Acme Support  ");
    expect(workspace.name).toBe("Acme Support");

    const db = createWorkspaceDb(workspace.id);
    const members = await db.workspaceMember.findMany();
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({
      userId: userId("single"),
      role: "owner",
      workspaceId: workspace.id,
    });
    const row = await db.workspace.findUniqueOrThrow({
      where: { id: workspace.id },
    });
    expect(row.widgetKey).toMatch(/^[A-Za-z0-9_-]{24}$/);
  });

  it("returns the same workspace when called again", async () => {
    const first = await onboard("repeat", "First");
    const second = await onboard("repeat", "Second");
    expect(second).toEqual(first);
  });

  it("creates one workspace under concurrent calls", async () => {
    const { client } = clientFor(session("concurrent"));
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        client.onboarding.createWorkspace({
          name: `Concurrent ${runId} ${i}`,
        }),
      ),
    );
    results.forEach((result) => createdWorkspaceIds.add(result.id));
    expect(new Set(results.map((result) => result.id)).size).toBe(1);

    const membership = await findMembershipByUserId(userId("concurrent"));
    expect(membership?.workspaceId).toBe(results[0]!.id);

    // No losing call left a workspace without an owner behind.
    const orphans = await findOrphanWorkspaces(`Concurrent ${runId} `);
    orphans.forEach((id) => createdWorkspaceIds.add(id));
    expect(orphans).toEqual([]);
  });

  it("ignores a client-supplied workspaceId", async () => {
    const victim = await onboard("victim");
    const { client } = clientFor(session("intruder"));
    const input = { name: "Intruder", workspaceId: victim.id } as {
      name: string;
    };
    const created = await client.onboarding.createWorkspace(input);
    createdWorkspaceIds.add(created.id);

    expect(created.id).not.toBe(victim.id);
    expect(await createWorkspaceDb(victim.id).workspaceMember.count()).toBe(1);
    expect(
      (await findMembershipByUserId(userId("intruder")))?.workspaceId,
    ).toBe(created.id);
  });
});

describe("workspace isolation", () => {
  let a: { id: string; name: string };
  let b: { id: string; name: string };

  beforeAll(async () => {
    a = await onboard("a", "Workspace A");
    b = await onboard("b", "Workspace B");
  });

  it("dashboard.workspace.get returns only the caller's workspace", async () => {
    expect(
      await clientFor(session("a")).client.dashboard.workspace.get(),
    ).toEqual(a);
    expect(
      await clientFor(session("b")).client.dashboard.workspace.get(),
    ).toEqual(b);
  });

  it("dashboard.workspace.get ignores a smuggled workspaceId", async () => {
    const get = clientFor(session("a")).client.dashboard.workspace.get as (
      input: unknown,
    ) => Promise<unknown>;
    expect(await get({ workspaceId: b.id })).toEqual(a);
  });

  it("A's scoped client cannot read B's rows", async () => {
    const db = createWorkspaceDb(a.id);

    expect(await db.workspace.findUnique({ where: { id: b.id } })).toBeNull();
    expect(await db.workspace.findFirst({ where: { id: b.id } })).toBeNull();
    expect(
      (await db.workspace.findMany()).map((workspace) => workspace.id),
    ).toEqual([a.id]);
    expect(await db.workspace.count({ where: { id: b.id } })).toBe(0);

    const bOwner = userId("b");
    expect(
      await db.workspaceMember.findUnique({ where: { userId: bOwner } }),
    ).toBeNull();
    expect(
      await db.workspaceMember.findFirst({ where: { workspaceId: b.id } }),
    ).toBeNull();
    expect(
      await db.workspaceMember.findMany({ where: { userId: bOwner } }),
    ).toEqual([]);
    expect(
      await db.workspaceMember.count({ where: { workspaceId: b.id } }),
    ).toBe(0);
    expect(
      (await db.workspaceMember.findMany()).every(
        (member) => member.workspaceId === a.id,
      ),
    ).toBe(true);
  });

  it("A's scoped client cannot update or delete B's rows", async () => {
    const db = createWorkspaceDb(a.id);
    const bOwner = userId("b");

    await expect(
      db.workspace.update({ where: { id: b.id }, data: { name: "Hijacked" } }),
    ).rejects.toThrow();
    expect(
      await db.workspace.updateMany({
        where: { id: b.id },
        data: { name: "Hijacked" },
      }),
    ).toEqual({ count: 0 });
    await expect(
      db.workspace.delete({ where: { id: b.id } }),
    ).rejects.toThrow();
    expect(await db.workspace.deleteMany({ where: { id: b.id } })).toEqual({
      count: 0,
    });

    await expect(
      db.workspaceMember.update({
        where: { userId: bOwner },
        data: { role: "owner" },
      }),
    ).rejects.toThrow();
    expect(
      await db.workspaceMember.updateMany({
        where: { workspaceId: b.id },
        data: { role: "owner" },
      }),
    ).toEqual({ count: 0 });
    await expect(
      db.workspaceMember.delete({ where: { userId: bOwner } }),
    ).rejects.toThrow();
    expect(
      await db.workspaceMember.deleteMany({ where: { workspaceId: b.id } }),
    ).toEqual({ count: 0 });

    // B is untouched.
    const bDb = createWorkspaceDb(b.id);
    expect(
      await bDb.workspace.findUnique({
        where: { id: b.id },
        select: { id: true, name: true },
      }),
    ).toEqual(b);
    expect(await bDb.workspaceMember.count()).toBe(1);
  });

  it("A's scoped client cannot create rows in B or move rows out of A", async () => {
    const db = createWorkspaceDb(a.id);

    await expect(
      db.workspaceMember.create({
        data: { workspaceId: b.id, userId: userId("planted"), role: "owner" },
      }),
    ).rejects.toThrow(WorkspaceScopeError);
    await expect(
      db.workspaceMember.createMany({
        data: [{ workspaceId: b.id, userId: userId("planted"), role: "owner" }],
      }),
    ).rejects.toThrow(WorkspaceScopeError);
    await expect(
      db.workspaceMember.updateMany({ data: { workspaceId: b.id } }),
    ).rejects.toThrow(WorkspaceScopeError);
    await expect(
      db.workspace.create({
        data: {
          name: "Second",
          widgetKey: runId,
          agentName: "Agent",
          greeting: "Hi",
        },
      }),
    ).rejects.toThrow(WorkspaceScopeError);
    await expect(
      db.workspace.update({
        where: { id: a.id },
        data: {
          members: { connect: { userId: userId("b") } },
        },
      }),
    ).rejects.toThrow(WorkspaceScopeError);
    expect(await findMembershipByUserId(userId("planted"))).toBeNull();
    expect(await createWorkspaceDb(b.id).workspaceMember.count()).toBe(1);
  });

  it("refuses to create or re-point memberships", async () => {
    const db = createWorkspaceDb(a.id);
    const planted = userId("a-extra");

    await expect(
      db.workspaceMember.create({
        data: { userId: planted, role: "owner" } as never,
      }),
    ).rejects.toThrow(WorkspaceScopeError);
    await expect(
      db.workspaceMember.upsert({
        where: { userId: planted },
        create: { userId: planted, role: "owner" } as never,
        update: {},
      }),
    ).rejects.toThrow(WorkspaceScopeError);
    await expect(
      db.workspaceMember.updateMany({ data: { userId: planted } }),
    ).rejects.toThrow(WorkspaceScopeError);
    await expect(
      db.workspaceMember.updateMany({ data: { id: randomUUID() } }),
    ).rejects.toThrow(WorkspaceScopeError);
    expect(await findMembershipByUserId(planted)).toBeNull();
    expect((await findMembershipByUserId(userId("a")))?.workspaceId).toBe(a.id);
  });
});

describe("scoped client surface", () => {
  const OPERATIONS = [
    "findUnique",
    "findUniqueOrThrow",
    "findFirst",
    "findFirstOrThrow",
    "findMany",
    "count",
    "aggregate",
    "groupBy",
    "create",
    "createMany",
    "createManyAndReturn",
    "update",
    "updateMany",
    "updateManyAndReturn",
    "upsert",
    "delete",
    "deleteMany",
  ];

  it("exposes only the whitelisted operations, frozen", () => {
    const db = createWorkspaceDb(randomUUID());
    expect(Object.keys(db).sort()).toEqual([
      "allowedDomain",
      "chunk",
      "chunks",
      "conversation",
      "knowledgeSource",
      "message",
      "transaction",
      "visitor",
      "workspace",
      "workspaceMember",
    ]);
    expect(typeof db.transaction).toBe("function");
    expect(Object.isFrozen(db)).toBe(true);
    for (const delegate of [
      db.workspace,
      db.workspaceMember,
      db.allowedDomain,
      db.visitor,
      db.conversation,
      db.knowledgeSource,
      db.message,
    ]) {
      expect(Object.keys(delegate).sort()).toEqual([...OPERATIONS].sort());
      expect(Object.isFrozen(delegate)).toBe(true);
      for (const key of [
        "$parent",
        "$queryRawUnsafe",
        "$executeRawUnsafe",
        "$transaction",
        "fields",
        "findRaw",
        "aggregateRaw",
        "name",
      ]) {
        expect(key in delegate, key).toBe(false);
      }
    }
    // Chunks are read-only through Prisma; writes and search are the
    // workspace-bound TypedSQL functions of `chunks`.
    expect(Object.keys(db.chunk).sort()).toEqual([
      "count",
      "findFirst",
      "findMany",
    ]);
    expect(Object.isFrozen(db.chunk)).toBe(true);
    expect(Object.keys(db.chunks).sort()).toEqual([
      "deleteForSource",
      "replaceForSource",
      "search",
    ]);
    expect(Object.isFrozen(db.chunks)).toBe(true);
    for (const key of ["$parent", "$queryRawTyped", "$transaction"]) {
      expect(key in db.chunk, key).toBe(false);
      expect(key in db.chunks, key).toBe(false);
    }
  });

  it("does not reach the raw client through any property", () => {
    const db = createWorkspaceDb(randomUUID());
    const { transaction, ...delegates } = db;
    expect(typeof transaction).toBe("function");
    const reachable = delegates as unknown as Record<
      string,
      Record<string, unknown>
    >;
    for (const delegate of Object.values(reachable)) {
      for (const value of Object.values(delegate)) {
        expect(typeof value).toBe("function");
        expect("$parent" in (value as object)).toBe(false);
      }
    }
    expect("$queryRawUnsafe" in db).toBe(false);
  });
});

describe("workspace name validation", () => {
  const { client } = clientFor(session("names"));

  it.each([
    ["empty", ""],
    ["blank", "   "],
    ["a NUL byte", "Acme\u0000Support"],
    ["a control character", "Acme\u0007"],
    ["zero-width characters only", "\u200b"],
    ["format characters only", "\u200b\u200d\u2060"],
    ["over 60 characters", "x".repeat(61)],
    ["a Hangul filler only", "\u3164"],
    ["a combining mark only", "\u0301"],
    ["a bidi override", "\u202Eevil.com"],
    ["a line separator", "Acme\u2028Support"],
    ["a private-use character", "Acme\uE000"],
  ])("refuses %s with BAD_REQUEST", async (_label, name) => {
    await expectCode(
      client.onboarding.createWorkspace({ name }),
      "BAD_REQUEST",
    );
  });

  it("creates nothing for a refused name", async () => {
    expect(await findMembershipByUserId(userId("names"))).toBeNull();
  });
});
