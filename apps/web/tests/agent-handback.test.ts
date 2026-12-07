/**
 * Hand back (`dashboard.conversations.handBack`) and the chunks an answer
 * used (`dashboard.conversations.messageChunks`), with their workspace
 * isolation, against the Development database with fake models.
 */
import { randomUUID } from "node:crypto";

import { createWorkspaceDb } from "@marshal-desk/db";
import { ORPCError } from "@orpc/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  addReadySource,
  axis,
  deleteWorkspaces,
  fakeAnswerModel,
  fakeClassifier,
  fakeEmbedding,
  type FakeModels,
  harness,
  ON_TOPIC,
  onboardWorkspace,
  ownerClient,
  type TestWorkspace,
  widgetClient,
} from "./agent-helpers";

const runId = randomUUID().slice(0, 8);
const prefix = `handback-test-${runId}`;
const created = new Set<string>();

let a: TestWorkspace;
let b: TestWorkspace;
let aChunks: string[];

beforeAll(async () => {
  [a, b] = await Promise.all([
    onboardWorkspace(prefix, "a", created),
    onboardWorkspace(prefix, "b", created),
  ]);
  ({ chunkIds: aChunks } = await addReadySource(a.id, "Hours", [
    { text: "Open 9 to 6, Monday to Saturday.", embedding: axis(0) },
    { text: "Closed on Sunday.", embedding: axis(0) },
  ]));
  await addReadySource(b.id, "B doc", [{ text: "B", embedding: axis(0) }]);
});

afterAll(() => deleteWorkspaces(created));

async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ORPCError);
  expect((error as ORPCError<string, unknown>).code).toBe(code);
}

function answering(text = "We're open 9 to 6."): FakeModels {
  return {
    classifier: fakeClassifier(ON_TOPIC),
    answer: fakeAnswerModel([{ type: "text", text }]),
    embedding: fakeEmbedding(axis(0)),
  };
}

/** A conversation in `ws` whose first message the agent answered. */
async function answered(ws: TestWorkspace, fakes = answering()) {
  const h = harness(() => fakes);
  const visitor = await widgetClient(h).session({
    widgetKey: ws.widgetKey,
    hostOrigin: "http://localhost:5555",
  });
  const sent = await widgetClient(h, visitor.token).sendMessage({
    body: "When are you open?",
  });
  await h.deferred.flush();
  const token = sent.session?.token ?? visitor.token;
  return { h, token, conversationId: sent.conversation!.id, fakes };
}

describe("dashboard.conversations.handBack", () => {
  it("moves Human → Agent with the notice, and the next visitor message runs the agent", async () => {
    const fakes = answering();
    const { h, token, conversationId } = await answered(a, fakes);
    const owner = ownerClient(a.owner, h);
    await owner.dashboard.conversations.reply({
      id: conversationId,
      body: "We also open on holidays.",
    });

    const detail = await owner.dashboard.conversations.handBack({
      id: conversationId,
    });
    expect(detail.state).toBe("agent");
    expect(detail.messages.at(-1)).toMatchObject({
      sender: "system",
      event: "handback",
      body: `You're now chatting with ${a.agentName}`,
    });
    await h.deferred.flush();
    const types = h.publisher.types();
    expect(types.slice(-3)).toEqual([
      "message.created",
      "conversation.state",
      "conversation.activity",
    ]);
    // No agent run starts on Hand back.
    expect(fakes.answer.doStreamCalls).toHaveLength(1);

    await widgetClient(h, token).sendMessage({ body: "And on Sunday?" });
    await h.deferred.flush();
    expect(fakes.answer.doStreamCalls).toHaveLength(2);
    const prompt = fakes.answer.doStreamCalls[1]!.prompt;
    const text = JSON.stringify(prompt);
    // The owner's reply is marked as the business's, as an assistant turn.
    const ownerTurn = prompt.find((message) =>
      JSON.stringify(message).includes("We also open on holidays."),
    )!;
    expect(ownerTurn.role).toBe("assistant");
    expect(JSON.stringify(ownerTurn)).toContain(
      "[Reply from Sam, a member of the business's team]",
    );
    expect(text).toContain("handed the conversation back");
    expect(text).not.toContain("joined the conversation");
  });

  it("moves Waiting → Agent", async () => {
    const fakes: FakeModels = {
      ...answering(),
      embedding: fakeEmbedding(axis(9)),
    };
    const { conversationId } = await answered(a, fakes);
    const owner = ownerClient(a.owner);
    expect(
      (await owner.dashboard.conversations.get({ id: conversationId })).state,
    ).toBe("waiting");
    const detail = await owner.dashboard.conversations.handBack({
      id: conversationId,
    });
    expect(detail.state).toBe("agent");
    expect(detail.messages.at(-1)!.body).toBe(
      `You're now chatting with ${a.agentName}`,
    );
  });

  it("refuses Agent and Closed with INVALID_STATE", async () => {
    const { conversationId } = await answered(a);
    const owner = ownerClient(a.owner);
    await expectCode(
      owner.dashboard.conversations.handBack({ id: conversationId }),
      "INVALID_STATE",
    );
    await owner.dashboard.conversations.close({ id: conversationId });
    await expectCode(
      owner.dashboard.conversations.handBack({ id: conversationId }),
      "INVALID_STATE",
    );
  });

  it("refuses with AGENT_OFF while the agent is off", async () => {
    const ws = await onboardWorkspace(prefix, "off", created);
    const h = harness(() => answering());
    const visitor = await widgetClient(h).session({
      widgetKey: ws.widgetKey,
      hostOrigin: "http://localhost:5555",
    });
    const sent = await widgetClient(h, visitor.token).sendMessage({
      body: "Hello?",
    });
    const conversationId = sent.conversation!.id;
    expect(sent.conversation!.state).toBe("waiting");
    const owner = ownerClient(ws.owner);
    // No Ready source.
    await expectCode(
      owner.dashboard.conversations.handBack({ id: conversationId }),
      "AGENT_OFF",
    );
    // Ready source, switch off.
    await addReadySource(ws.id, "Doc", [{ text: "x", embedding: axis(0) }]);
    await owner.dashboard.settings.update({ agentEnabled: false });
    await expectCode(
      owner.dashboard.conversations.handBack({ id: conversationId }),
      "AGENT_OFF",
    );
    await owner.dashboard.settings.update({ agentEnabled: true });
    expect(
      (await owner.dashboard.conversations.handBack({ id: conversationId }))
        .state,
    ).toBe("agent");
  });

  it("treats another workspace's conversation as missing", async () => {
    const { conversationId } = await answered(b);
    await ownerClient(b.owner).dashboard.conversations.takeOver({
      id: conversationId,
    });
    await expectCode(
      ownerClient(a.owner).dashboard.conversations.handBack({
        id: conversationId,
      }),
      "CONVERSATION_NOT_FOUND",
    );
    await expectCode(
      ownerClient(a.owner).dashboard.conversations.handBack({
        id: randomUUID(),
      }),
      "CONVERSATION_NOT_FOUND",
    );
    const row = await createWorkspaceDb(b.id).conversation.findUnique({
      where: { id: conversationId },
      select: { state: true },
    });
    expect(row?.state).toBe("human");
  });
});

describe("dashboard.conversations.messageChunks", () => {
  async function answerId(workspaceId: string, conversationId: string) {
    const row = await createWorkspaceDb(workspaceId).message.findFirst({
      where: { conversationId, sender: "agent", messageClass: "on_topic" },
      select: { id: true, chunkIds: true },
    });
    return row!;
  }

  it("returns the chunks an answer used, in order, with source titles", async () => {
    const { conversationId } = await answered(a);
    const answer = await answerId(a.id, conversationId);
    expect([...answer.chunkIds].sort()).toEqual([...aChunks].sort());
    const result = await ownerClient(
      a.owner,
    ).dashboard.conversations.messageChunks({
      id: conversationId,
      messageId: answer.id,
    });
    expect(result.missing).toBe(0);
    expect(result.chunks.map((c) => c.id)).toEqual(answer.chunkIds);
    expect(result.chunks[0]).toMatchObject({ sourceTitle: "Hours" });
    expect(result.chunks.map((c) => c.text).sort()).toEqual([
      "Closed on Sunday.",
      "Open 9 to 6, Monday to Saturday.",
    ]);
  });

  it("counts chunks gone since as missing", async () => {
    const ws = await onboardWorkspace(prefix, "missing", created);
    const source = await addReadySource(ws.id, "Old", [
      { text: "old text", embedding: axis(0) },
    ]);
    await addReadySource(ws.id, "Keep", [
      { text: "kept text", embedding: axis(0) },
    ]);
    const { conversationId } = await answered(ws);
    const answer = await answerId(ws.id, conversationId);
    expect(answer.chunkIds).toHaveLength(2);
    await createWorkspaceDb(ws.id).chunks.deleteForSource(source.sourceId);
    const result = await ownerClient(
      ws.owner,
    ).dashboard.conversations.messageChunks({
      id: conversationId,
      messageId: answer.id,
    });
    expect(result.missing).toBe(1);
    expect(result.chunks.map((c) => c.text)).toEqual(["kept text"]);
  });

  it("refuses non-agent messages, other conversations and other workspaces", async () => {
    const { conversationId } = await answered(a);
    const answer = await answerId(a.id, conversationId);
    const visitorMessage = await createWorkspaceDb(a.id).message.findFirst({
      where: { conversationId, sender: "visitor" },
      select: { id: true },
    });
    const owner = ownerClient(a.owner).dashboard.conversations;
    await expectCode(
      owner.messageChunks({
        id: conversationId,
        messageId: visitorMessage!.id,
      }),
      "CONVERSATION_NOT_FOUND",
    );
    const other = await answered(a);
    await expectCode(
      owner.messageChunks({ id: other.conversationId, messageId: answer.id }),
      "CONVERSATION_NOT_FOUND",
    );
    // B's owner can't read A's answer's chunks.
    await expectCode(
      ownerClient(b.owner).dashboard.conversations.messageChunks({
        id: conversationId,
        messageId: answer.id,
      }),
      "CONVERSATION_NOT_FOUND",
    );
    // And A's owner can't read B's.
    const bConversation = await answered(b);
    const bAnswer = await answerId(b.id, bConversation.conversationId);
    await expectCode(
      owner.messageChunks({
        id: bConversation.conversationId,
        messageId: bAnswer.id,
      }),
      "CONVERSATION_NOT_FOUND",
    );
  });

  it("A's scoped chunk reads and vector functions never reach B's chunks", async () => {
    const bIds = (
      await createWorkspaceDb(b.id).chunk.findMany({ select: { id: true } })
    ).map((row) => row.id);
    expect(bIds.length).toBeGreaterThan(0);
    const db = createWorkspaceDb(a.id);
    expect(await db.chunk.findMany({ where: { id: { in: bIds } } })).toEqual(
      [],
    );
    expect(await db.chunk.findFirst({ where: { id: bIds[0] } })).toBeNull();
    expect(await db.chunk.count({ where: { id: { in: bIds } } })).toBe(0);
    const bSource = await createWorkspaceDb(b.id).knowledgeSource.findFirst({
      select: { id: true },
    });
    expect(await db.chunks.deleteForSource(bSource!.id)).toBe(0);
    await expect(
      db.chunks.replaceForSource({
        sourceId: bSource!.id,
        chunks: [{ ordinal: 99, text: "planted", embedding: axis(0) }],
      }),
    ).rejects.toThrow();
    expect(await createWorkspaceDb(b.id).chunk.count()).toBe(bIds.length);
  });
});
