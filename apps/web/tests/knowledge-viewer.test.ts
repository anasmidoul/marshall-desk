/**
 * `dashboard.knowledge.chunks` (the source viewer) and the `sourceId` on an
 * agent answer's chunks, against the Development database.
 */
import { randomUUID } from "node:crypto";

import { ORPCError } from "@orpc/server";
import { afterAll, describe, expect, it } from "vitest";

import {
  addReadySource,
  axis,
  deleteWorkspaces,
  onboardWorkspace,
  ownerClient,
  ownerSession,
} from "./agent-helpers";

const prefix = `viewer-${randomUUID().slice(0, 8)}`;
const created = new Set<string>();

afterAll(() => deleteWorkspaces(created));

async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ORPCError);
  expect((error as ORPCError<string, unknown>).code).toBe(code);
}

describe("dashboard.knowledge.chunks", () => {
  it("returns a source's chunks in order, to its own workspace only", async () => {
    const a = await onboardWorkspace(prefix, "a", created);
    const b = await onboardWorkspace(prefix, "b", created);
    const { sourceId, chunkIds } = await addReadySource(a.id, "handbook.md", [
      { text: "First passage.", embedding: axis(0) },
      { text: "Second passage.", embedding: axis(1) },
    ]);

    expect(
      await ownerClient(a.owner).dashboard.knowledge.chunks({ id: sourceId }),
    ).toEqual({
      id: sourceId,
      title: "handbook.md",
      type: "text",
      status: "ready",
      chunks: [
        { id: chunkIds[0], ordinal: 0, text: "First passage." },
        { id: chunkIds[1], ordinal: 1, text: "Second passage." },
      ],
    });

    await expectCode(
      ownerClient(b.owner).dashboard.knowledge.chunks({ id: sourceId }),
      "KNOWLEDGE_SOURCE_NOT_FOUND",
    );
    await expectCode(
      ownerClient(a.owner).dashboard.knowledge.chunks({ id: randomUUID() }),
      "KNOWLEDGE_SOURCE_NOT_FOUND",
    );
  });

  it("needs a signed-in owner with a workspace", async () => {
    await expectCode(
      ownerClient(ownerSession(prefix, "nobody")).dashboard.knowledge.chunks({
        id: randomUUID(),
      }),
      "NO_WORKSPACE",
    );
  });
});
