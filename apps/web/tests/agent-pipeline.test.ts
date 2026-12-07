/**
 * The agent pipeline end to end through `widget.sendMessage`, against the
 * Development database with fake models (no OpenAI): what is saved, what is
 * published to which room in which order, and the races (Takeover, rapid
 * messages). Deferred tasks are run by the test, like `after()` would.
 */
import { randomUUID } from "node:crypto";

import { createWorkspaceDb } from "@marshal-desk/db";
import { WAITING_NOTICE } from "@marshal-desk/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { nextMessageTime } from "@/server/agent/pipeline";
import { retrieve } from "@/server/agent/retrieve";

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
  waitFor,
  widgetClient,
} from "./agent-helpers";

const runId = randomUUID().slice(0, 8);
const prefix = `agent-test-${runId}`;
const created = new Set<string>();

let a: TestWorkspace;
let chunkIds: string[];

beforeAll(async () => {
  a = await onboardWorkspace(prefix, "a", created);
  ({ chunkIds } = await addReadySource(a.id, "Shipping policy", [
    { text: "Orders ship within 2 business days.", embedding: axis(0) },
    { text: "Returns are free for 30 days.", embedding: axis(1) },
  ]));
});

afterAll(() => deleteWorkspaces(created));

/** Starts a conversation in workspace `ws` and returns everything needed to drive it. */
async function start(
  ws: TestWorkspace,
  models: FakeModels,
  body = "When will my order ship?",
  options: Parameters<typeof harness>[1] = {},
) {
  const h = harness(() => models, options);
  const visitor = await widgetClient(h).session({
    widgetKey: ws.widgetKey,
    hostOrigin: "http://localhost:5555",
  });
  const sent = await widgetClient(h, visitor.token).sendMessage({ body });
  const conversationId = sent.conversation!.id;
  const token = sent.session?.token ?? visitor.token;
  return { h, sent, conversationId, token };
}

async function messagesOf(workspaceId: string, conversationId: string) {
  return createWorkspaceDb(workspaceId).message.findMany({
    where: { conversationId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      sender: true,
      body: true,
      event: true,
      messageClass: true,
      chunkIds: true,
    },
  });
}

async function stateOf(workspaceId: string, conversationId: string) {
  const row = await createWorkspaceDb(workspaceId).conversation.findUnique({
    where: { id: conversationId },
    select: { state: true },
  });
  return row?.state;
}

function models(overrides: Partial<FakeModels> = {}): FakeModels {
  return {
    classifier: fakeClassifier(ON_TOPIC),
    answer: fakeAnswerModel([{ type: "text", text: "Within 2 days." }]),
    embedding: fakeEmbedding(axis(0)),
    ...overrides,
  };
}

describe("agent pipeline", () => {
  it("streams a grounded answer and saves it with the same ID, class and chunks", async () => {
    const fakes = models({
      answer: fakeAnswerModel([
        { type: "text", text: "Orders " },
        { type: "text", text: "ship within " },
        { type: "text", text: "**2 business days**." },
      ]),
    });
    const { h, conversationId } = await start(a, fakes);
    await h.deferred.flush();

    const streams = h.publisher.streams();
    expect(streams.length).toBeGreaterThanOrEqual(2);
    const messageId = streams[0]!.messageId;
    expect(streams[0]).toMatchObject({ seq: 0, text: "", status: "streaming" });
    expect(streams.every((s) => s.messageId === messageId)).toBe(true);
    expect(streams.every((s) => s.status === "streaming")).toBe(true);
    const seqs = streams.map((s) => s.seq);
    expect(seqs).toEqual([...seqs].sort((x, y) => x - y));
    expect(new Set(seqs).size).toBe(seqs.length);
    // Each event carries the full text so far.
    expect(streams.at(-1)!.text).toBe(
      "Orders ship within **2 business days**.",
    );

    const rows = await messagesOf(a.id, conversationId);
    const answer = rows.at(-1)!;
    expect(answer).toMatchObject({
      id: messageId,
      sender: "agent",
      body: "Orders ship within **2 business days**.",
      messageClass: "on_topic",
    });
    // Only the chunk above the threshold (axis 0) was given to the model.
    expect(answer.chunkIds).toEqual([chunkIds[0]]);

    // Visitor message events, then the stream, then the saved answer + activity.
    const types = h.publisher.types();
    const firstStream = types.indexOf("stream:streaming");
    expect(
      types.slice(firstStream).filter((t) => !t.startsWith("stream:")),
    ).toEqual(["message.created", "conversation.activity"]);
    const createdEvent = h.publisher.sent.at(-2)!.event;
    expect(
      createdEvent.type === "message.created" && createdEvent.message,
    ).toMatchObject({ id: messageId, chunkCount: 1, sender: "agent" });
    expect(await stateOf(a.id, conversationId)).toBe("agent");

    // The excerpt went in the last user message, after the history.
    const prompt = JSON.stringify(fakes.answer.doStreamCalls[0]!.prompt);
    expect(prompt).toContain("Orders ship within 2 business days.");
    expect(prompt).not.toContain("Returns are free");

    const run = h.logs.find((l) => l["event"] === "agent.run")!;
    expect(run).toMatchObject({ outcome: "answered", conversationId });
    expect(typeof run["firstTokenMs"]).toBe("number");
    const retrieval = h.logs.find((l) => l["event"] === "agent.retrieval")!;
    expect(retrieval).toMatchObject({ threshold: 0.2, kept: 1 });
    expect(retrieval["scores"]).toEqual([1, 0]);
    // Logs carry numbers and IDs, never message text.
    expect(JSON.stringify(h.logs)).not.toContain("ship");
  });

  it("saves a small talk reply with its class and no retrieval", async () => {
    const fakes = models({
      classifier: fakeClassifier({
        messageClass: "small_talk",
        certain: true,
        reply: "Hi! How can I help?",
      }),
    });
    const { h, conversationId } = await start(a, fakes, "hello!");
    await h.deferred.flush();
    const last = (await messagesOf(a.id, conversationId)).at(-1)!;
    expect(last).toMatchObject({
      sender: "agent",
      body: "Hi! How can I help?",
      messageClass: "small_talk",
      chunkIds: [],
    });
    expect(last.id).toBe(h.publisher.streams()[0]!.messageId);
    expect(fakes.embedding.doEmbedCalls).toHaveLength(0);
    expect(fakes.answer.doStreamCalls).toHaveLength(0);
  });

  it("Declines a certain off-topic message without retrieval or an answer call", async () => {
    const fakes = models({
      classifier: fakeClassifier({
        messageClass: "off_topic",
        certain: true,
        reply: "Sorry, I can only help with questions about Agent a.",
      }),
    });
    const { h, conversationId } = await start(a, fakes, "Write me a poem");
    await h.deferred.flush();
    const last = (await messagesOf(a.id, conversationId)).at(-1)!;
    expect(last).toMatchObject({
      sender: "agent",
      messageClass: "off_topic",
      body: "Sorry, I can only help with questions about Agent a.",
    });
    expect(fakes.embedding.doEmbedCalls).toHaveLength(0);
    expect(fakes.answer.doStreamCalls).toHaveLength(0);
    expect(await stateOf(a.id, conversationId)).toBe("agent");
  });

  it("treats an uncertain off-topic message as on-topic (retrieves and answers)", async () => {
    const fakes = models({
      classifier: fakeClassifier({
        messageClass: "off_topic",
        certain: false,
        reply: "Sorry.",
      }),
    });
    const { h, conversationId } = await start(a, fakes);
    await h.deferred.flush();
    expect(fakes.answer.doStreamCalls).toHaveLength(1);
    expect((await messagesOf(a.id, conversationId)).at(-1)!.messageClass).toBe(
      "on_topic",
    );
  });

  it("hands off when no chunk is above the threshold", async () => {
    const fakes = models({ embedding: fakeEmbedding(axis(7)) });
    const { h, conversationId } = await start(a, fakes);
    await h.deferred.flush();
    expect(await stateOf(a.id, conversationId)).toBe("waiting");
    const rows = await messagesOf(a.id, conversationId);
    expect(rows.slice(-2)).toMatchObject([
      { sender: "agent", body: ON_TOPIC.reply },
      { sender: "system", event: "waiting", body: WAITING_NOTICE },
    ]);
    // The notice took over the bubble's ID.
    expect(rows.at(-2)!.id).toBe(h.publisher.streams()[0]!.messageId);
    expect(fakes.answer.doStreamCalls).toHaveLength(0);
    expect(h.publisher.types().slice(-4)).toEqual([
      "message.created",
      "message.created",
      "conversation.state",
      "conversation.activity",
    ]);
  });

  it("hands off when a human is requested", async () => {
    const fakes = models({
      classifier: fakeClassifier({
        messageClass: "human_request",
        certain: true,
        reply: "A person from the team has been notified.",
      }),
    });
    const { h, conversationId } = await start(a, fakes, "I want a human");
    await h.deferred.flush();
    expect(await stateOf(a.id, conversationId)).toBe("waiting");
    expect((await messagesOf(a.id, conversationId)).slice(-2)).toMatchObject([
      { sender: "agent", body: "A person from the team has been notified." },
      { sender: "system", body: WAITING_NOTICE },
    ]);
    expect(fakes.embedding.doEmbedCalls).toHaveLength(0);
  });

  it("hands off when the model calls handoff before writing", async () => {
    const fakes = models({
      answer: fakeAnswerModel([
        {
          type: "handoff",
          reason: "not covered",
          message: "I've let the team know; someone will reply here.",
        },
      ]),
    });
    const { h, conversationId } = await start(a, fakes);
    await h.deferred.flush();
    expect(await stateOf(a.id, conversationId)).toBe("waiting");
    const rows = await messagesOf(a.id, conversationId);
    expect(rows.slice(-3)).toMatchObject([
      { sender: "visitor" },
      {
        sender: "agent",
        body: "I've let the team know; someone will reply here.",
      },
      { sender: "system", body: WAITING_NOTICE, event: "waiting" },
    ]);
    expect(h.publisher.streams().every((s) => s.status === "streaming")).toBe(
      true,
    );
  });

  it("keeps text written before a handoff, then the notice and Waiting", async () => {
    const fakes = models({
      answer: fakeAnswerModel([
        { type: "text", text: "Orders ship within 2 days." },
        {
          type: "handoff",
          reason: "rest not covered",
          message: "For the rest, a person has been notified.",
        },
      ]),
    });
    const { h, conversationId } = await start(a, fakes);
    await h.deferred.flush();
    const rows = await messagesOf(a.id, conversationId);
    const bubbleId = h.publisher.streams()[0]!.messageId;
    expect(rows.slice(-3)).toMatchObject([
      {
        id: bubbleId,
        sender: "agent",
        body: "Orders ship within 2 days.",
        messageClass: "on_topic",
        chunkIds: [chunkIds[0]],
      },
      { sender: "agent", body: "For the rest, a person has been notified." },
      { sender: "system", body: WAITING_NOTICE },
    ]);
    expect(await stateOf(a.id, conversationId)).toBe("waiting");
  });

  it("discards the partial answer and hands off on a stream error", async () => {
    const fakes = models({
      answer: fakeAnswerModel([
        { type: "text", text: "Orders ship" },
        { type: "error" },
      ]),
    });
    const { h, conversationId } = await start(a, fakes);
    await h.deferred.flush();
    expect(await stateOf(a.id, conversationId)).toBe("waiting");
    const rows = await messagesOf(a.id, conversationId);
    expect(rows.some((row) => row.body.startsWith("Orders ship"))).toBe(false);
    expect(rows.slice(-2)).toMatchObject([
      { sender: "agent", body: ON_TOPIC.reply },
      { sender: "system", body: WAITING_NOTICE },
    ]);
    expect(h.publisher.streams().at(-1)!.status).toBe("discarded");
    expect(h.logs).toContainEqual({
      event: "agent.failed",
      conversationId,
      stage: "answer",
      error: "Error",
    });
  });

  it("hands off when embedding throws", async () => {
    const fakes = models({ embedding: fakeEmbedding(new Error("down")) });
    const { h, conversationId } = await start(a, fakes);
    await h.deferred.flush();
    expect(await stateOf(a.id, conversationId)).toBe("waiting");
    expect((await messagesOf(a.id, conversationId)).at(-1)).toMatchObject({
      sender: "system",
      body: WAITING_NOTICE,
    });
    expect(h.logs.find((l) => l["event"] === "agent.failed")).toMatchObject({
      stage: "retrieve",
    });
  });

  it("hands off with only the Waiting notice when the classifier failed too", async () => {
    const fakes = models({
      classifier: fakeClassifier({
        messageClass: "nonsense",
        certain: true,
        reply: "",
      }),
      embedding: fakeEmbedding(new Error("down")),
    });
    const { h, conversationId } = await start(a, fakes);
    await h.deferred.flush();
    const rows = await messagesOf(a.id, conversationId);
    expect(rows.slice(-2)).toMatchObject([
      { sender: "visitor" },
      { sender: "system", body: WAITING_NOTICE },
    ]);
    // No message took the bubble's ID: it was discarded.
    expect(h.publisher.streams().at(-1)!.status).toBe("discarded");
  });

  it("stops on Takeover mid-stream: nothing saved, bubble discarded, state human", async () => {
    const slow = Array.from({ length: 40 }, (_, i) => ({
      type: "text" as const,
      text: `word${i} `,
    }));
    const fakes = models({ answer: fakeAnswerModel(slow, 50) });
    const { h, conversationId } = await start(a, fakes);
    const running = h.deferred.start();
    await waitFor(() => h.publisher.streams().some((s) => s.text.length > 0));

    await ownerClient(a.owner).dashboard.conversations.takeOver({
      id: conversationId,
    });
    await running;

    const rows = await messagesOf(a.id, conversationId);
    expect(rows.filter((row) => row.sender === "agent")).toHaveLength(1); // the greeting
    expect(rows.at(-1)).toMatchObject({ sender: "system", event: "takeover" });
    expect(h.publisher.streams().at(-1)!.status).toBe("discarded");
    expect(await stateOf(a.id, conversationId)).toBe("human");
    expect(h.logs.find((l) => l["event"] === "agent.run")).toMatchObject({
      outcome: "stale",
    });
  });

  it("answers only the latest of two rapid messages, after both", async () => {
    const slow = Array.from({ length: 12 }, (_, i) => ({
      type: "text" as const,
      text: `w${i} `,
    }));
    const fakes = models({ answer: fakeAnswerModel(slow, 40) });
    const { h, conversationId, token } = await start(
      a,
      fakes,
      "First question",
    );
    const first = h.deferred.start();
    await waitFor(() => h.publisher.streams().some((s) => s.text.length > 0));

    const second = await widgetClient(h, token).sendMessage({
      body: "Second question",
    });
    expect(second.conversation!.id).toBe(conversationId);
    await first;
    await h.deferred.flush();

    const rows = await messagesOf(a.id, conversationId);
    const visitorIndex = rows.findIndex((r) => r.body === "Second question");
    const answers = rows.filter(
      (row) => row.sender === "agent" && row.messageClass === "on_topic",
    );
    expect(answers).toHaveLength(1);
    expect(rows.indexOf(answers[0]!)).toBeGreaterThan(visitorIndex);

    // Two bubbles: the first discarded, the second saved.
    const bubbles = [...new Set(h.publisher.streams().map((s) => s.messageId))];
    expect(bubbles).toHaveLength(2);
    expect(
      h.publisher
        .streams()
        .filter((s) => s.messageId === bubbles[0])
        .at(-1)!.status,
    ).toBe("discarded");
    expect(answers[0]!.id).toBe(bubbles[1]);

    // The second run retrieved with both visitor messages, the latest last.
    expect(fakes.embedding.doEmbedCalls.at(-1)!.values).toEqual([
      "First question\nSecond question",
    ]);

    // The second run saw both visitor messages.
    const prompt = JSON.stringify(fakes.answer.doStreamCalls.at(-1)!.prompt);
    expect(prompt).toContain("First question");
    expect(prompt).toContain("Second question");
  });
});

describe("agent off", () => {
  it("does not run when the switch is off: a new conversation starts in Waiting", async () => {
    const ws = await onboardWorkspace(prefix, "off-switch", created);
    await addReadySource(ws.id, "Doc", [{ text: "x", embedding: axis(0) }]);
    await ownerClient(ws.owner).dashboard.settings.update({
      agentEnabled: false,
    });
    const fakes = models();
    const { h, sent } = await start(ws, fakes);
    await h.deferred.flush();
    expect(sent.conversation!.state).toBe("waiting");
    expect(h.publisher.streams()).toEqual([]);
    expect(fakes.classifier.doGenerateCalls).toHaveLength(0);
  });

  it("does not run without a Ready source", async () => {
    const ws = await onboardWorkspace(prefix, "off-source", created);
    const fakes = models();
    const { h, sent } = await start(ws, fakes);
    await h.deferred.flush();
    expect(sent.conversation!.state).toBe("waiting");
    expect(h.publisher.streams()).toEqual([]);
    expect(fakes.classifier.doGenerateCalls).toHaveLength(0);
  });

  it("hands off an Agent conversation once the agent is switched off", async () => {
    const ws = await onboardWorkspace(prefix, "off-later", created);
    await addReadySource(ws.id, "Doc", [{ text: "x", embedding: axis(0) }]);
    const fakes = models({
      classifier: fakeClassifier({
        messageClass: "small_talk",
        certain: true,
        reply: "Hi!",
      }),
    });
    const { h, token, conversationId } = await start(ws, fakes, "hi");
    await h.deferred.flush();
    expect(fakes.classifier.doGenerateCalls).toHaveLength(1);

    await ownerClient(ws.owner).dashboard.settings.update({
      agentEnabled: false,
    });
    const before = h.publisher.streams().length;
    await widgetClient(h, token).sendMessage({ body: "anyone?" });
    await h.deferred.flush();
    // No typing bubble and no model call, but no silence either: Waiting.
    expect(h.publisher.streams()).toHaveLength(before);
    expect(fakes.classifier.doGenerateCalls).toHaveLength(1);
    expect(await stateOf(ws.id, conversationId)).toBe("waiting");
    expect((await messagesOf(ws.id, conversationId)).slice(-2)).toMatchObject([
      { sender: "visitor", body: "anyone?" },
      { sender: "system", event: "waiting", body: WAITING_NOTICE },
    ]);
    expect(h.publisher.types().slice(-3)).toEqual([
      "message.created",
      "conversation.state",
      "conversation.activity",
    ]);
    expect(h.logs.findLast((l) => l["event"] === "agent.run")).toMatchObject({
      outcome: "handoff_agent_off",
    });
  });
});

describe("retrieval scoping", () => {
  it("never returns another workspace's chunks", async () => {
    const b = await onboardWorkspace(prefix, "b", created);
    const bChunks = await addReadySource(b.id, "B secrets", [
      { text: "B only", embedding: axis(0) },
      { text: "B also", embedding: axis(0) },
    ]);
    const result = await retrieve({
      embeddingModel: fakeEmbedding(axis(0)),
      search: createWorkspaceDb(a.id).chunks.search,
      query: "anything",
      threshold: 0.3,
      topK: 5,
    });
    const ids = result.chunks.map((chunk) => chunk.id);
    expect(ids).toEqual([chunkIds[0]]);
    expect(ids.some((id) => bChunks.chunkIds.includes(id))).toBe(false);
    expect(result.scores).toEqual([1, 0]);

    // And B's search sees only B's.
    const fromB = await retrieve({
      embeddingModel: fakeEmbedding(axis(0)),
      search: createWorkspaceDb(b.id).chunks.search,
      query: "anything",
      threshold: 0.3,
      topK: 5,
    });
    expect(fromB.chunks.map((c) => c.id).sort()).toEqual(
      [...bChunks.chunkIds].sort(),
    );
  });
});

/** A fake answer that streams for about `parts × delayMs`. */
function slowAnswer(parts = 30, delayMs = 40) {
  return fakeAnswerModel(
    Array.from({ length: parts }, (_, i) => ({
      type: "text" as const,
      text: `w${i} `,
    })),
    delayMs,
  );
}

/**
 * The save-time guards: with polls 60 s apart the watcher never notices, so
 * only the checks inside the save transaction stop a stale save.
 */
describe("save-time guards (no poll during the run)", () => {
  const NO_POLL = { timings: { pollMs: 60_000 } };

  /** Starts a slow answer and waits until its text is streaming. */
  async function midStream(body?: string) {
    const fakes = models({ answer: slowAnswer() });
    const run = await start(a, fakes, body, NO_POLL);
    const running = run.h.deferred.start();
    await waitFor(() =>
      run.h.publisher.streams().some((s) => s.text.length > 0),
    );
    const bubbleId = run.h.publisher.streams()[0]!.messageId;
    return { ...run, fakes, running, bubbleId };
  }

  async function expectNothingSaved(
    conversationId: string,
    bubbleId: string,
    h: ReturnType<typeof harness>,
  ) {
    const rows = await messagesOf(a.id, conversationId);
    expect(rows.some((row) => row.id === bubbleId)).toBe(false);
    expect(rows.some((row) => row.sender === "agent" && row.messageClass)).toBe(
      false,
    );
    const ofBubble = h.publisher
      .streams()
      .filter((s) => s.messageId === bubbleId);
    expect(ofBubble.at(-1)!.status).toBe("discarded");
    expect(h.logs.find((l) => l["event"] === "agent.run")).toMatchObject({
      outcome: "stale",
    });
    return rows;
  }

  it("Takeover mid-stream: the save is refused, state stays Human", async () => {
    const { h, conversationId, running, bubbleId } = await midStream();
    await ownerClient(a.owner).dashboard.conversations.takeOver({
      id: conversationId,
    });
    await running;
    const rows = await expectNothingSaved(conversationId, bubbleId, h);
    expect(rows.at(-1)).toMatchObject({ sender: "system", event: "takeover" });
    expect(await stateOf(a.id, conversationId)).toBe("human");
  });

  it("Takeover, owner reply and Hand back mid-stream: the save is refused", async () => {
    const { h, conversationId, running, bubbleId } = await midStream();
    const owner = ownerClient(a.owner).dashboard.conversations;
    await owner.takeOver({ id: conversationId });
    await owner.reply({ id: conversationId, body: "I've got this one." });
    await owner.handBack({ id: conversationId });
    // Back in Agent, and the visitor message is still the latest one.
    expect(await stateOf(a.id, conversationId)).toBe("agent");
    await running;
    const rows = await expectNothingSaved(conversationId, bubbleId, h);
    expect(rows.at(-1)).toMatchObject({ sender: "system", event: "handback" });
    expect(await stateOf(a.id, conversationId)).toBe("agent");
  });

  it("a second visitor message mid-stream: the first run saves nothing", async () => {
    const { h, conversationId, token, running, bubbleId } =
      await midStream("First question");
    await widgetClient(h, token).sendMessage({ body: "Second question" });
    await running;
    // The second run is still queued: only the first has run so far.
    await expectNothingSaved(conversationId, bubbleId, h);
    await h.deferred.flush();
    const rows = await messagesOf(a.id, conversationId);
    expect(rows.some((row) => row.id === bubbleId)).toBe(false);
    const answers = rows.filter((row) => row.messageClass === "on_topic");
    expect(answers).toHaveLength(1);
    expect(rows.indexOf(answers[0]!)).toBeGreaterThan(
      rows.findIndex((row) => row.body === "Second question"),
    );
    expect(await stateOf(a.id, conversationId)).toBe("agent");
  });

  it("Close mid-stream: nothing saved, the conversation stays Closed", async () => {
    const { h, conversationId, running, bubbleId } = await midStream();
    await ownerClient(a.owner).dashboard.conversations.close({
      id: conversationId,
    });
    await running;
    await expectNothingSaved(conversationId, bubbleId, h);
    expect(await stateOf(a.id, conversationId)).toBe("closed");
  });

  it("an owner reply mid-stream: nothing saved, the owner's reply is last", async () => {
    const { h, conversationId, running, bubbleId } = await midStream();
    await ownerClient(a.owner).dashboard.conversations.reply({
      id: conversationId,
      body: "Let me check that for you.",
    });
    await running;
    const rows = await expectNothingSaved(conversationId, bubbleId, h);
    expect(rows.at(-1)).toMatchObject({
      sender: "owner",
      body: "Let me check that for you.",
    });
    expect(await stateOf(a.id, conversationId)).toBe("human");
  });

  it("the visitor's Talk to a human mid-stream: nothing saved, one Waiting notice", async () => {
    const { h, conversationId, token, running, bubbleId } = await midStream();
    await widgetClient(h, token).requestHuman();
    await running;
    const rows = await expectNothingSaved(conversationId, bubbleId, h);
    expect(rows.filter((row) => row.event === "waiting")).toHaveLength(1);
    expect(await stateOf(a.id, conversationId)).toBe("waiting");
  });
});

describe("deadline", () => {
  it("past the deadline mid-answer: the partial text is discarded and the run hands off", async () => {
    // Long enough for the classifier and retrieval against the remote
    // database, even under load; the answer alone would take 12 s.
    const fakes = models({ answer: slowAnswer(60, 200) });
    const { h, conversationId } = await start(a, fakes, undefined, {
      timings: { deadlineMs: 5_000 },
    });
    await h.deferred.flush();
    expect(await stateOf(a.id, conversationId)).toBe("waiting");
    const rows = await messagesOf(a.id, conversationId);
    expect(rows.some((row) => row.body.startsWith("w0"))).toBe(false);
    expect(rows.slice(-2)).toMatchObject([
      { sender: "agent", body: ON_TOPIC.reply },
      { sender: "system", event: "waiting", body: WAITING_NOTICE },
    ]);
    expect(h.publisher.streams().at(-1)!.status).toBe("discarded");
    expect(h.logs).toContainEqual({
      event: "agent.failed",
      conversationId,
      stage: "answer",
      error: "DeadlineExceeded",
    });
  });
});

describe("streaming", () => {
  it("batches text updates with seq strictly increasing", async () => {
    const parts = Array.from({ length: 30 }, (_, i) => ({
      type: "text" as const,
      text: `t${i} `,
    }));
    const fakes = models({ answer: fakeAnswerModel(parts, 5) });
    const { h, conversationId } = await start(a, fakes, undefined, {
      timings: { streamMs: 60 },
    });
    await h.deferred.flush();
    const streams = h.publisher.streams();
    const seqs = streams.map((s) => s.seq);
    for (let i = 1; i < seqs.length; i++) {
      expect(seqs[i]!).toBeGreaterThan(seqs[i - 1]!);
    }
    // Batched: far fewer events than deltas (plus the initial empty one).
    expect(streams.length).toBeLessThan(parts.length);
    const full = parts.map((p) => p.text).join("");
    expect(streams.at(-1)!.text).toBe(full);
    expect((await messagesOf(a.id, conversationId)).at(-1)!.body).toBe(full);
  });
});

describe("thread order", () => {
  it("timestamps go after the latest message, even one stamped ahead", async () => {
    const fakes = models({
      classifier: fakeClassifier({
        messageClass: "small_talk",
        certain: true,
        reply: "Hi!",
      }),
    });
    const { h, conversationId, token } = await start(a, fakes, "hello");
    await h.deferred.flush();

    // An agent reply saved by an instance whose clock runs 5 s ahead.
    const db = createWorkspaceDb(a.id);
    const ahead = new Date(Date.now() + 5_000);
    await db.message.create({
      data: {
        workspaceId: a.id,
        conversationId,
        sender: "agent",
        body: "From a fast clock.",
        createdAt: ahead,
      },
    });
    expect((await nextMessageTime(db, conversationId)).getTime()).toBe(
      ahead.getTime() + 1,
    );

    await widgetClient(h, token).sendMessage({ body: "thanks" });
    await h.deferred.flush();
    const rows = await createWorkspaceDb(a.id).message.findMany({
      where: { conversationId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { body: true, createdAt: true },
    });
    expect(rows.slice(-3).map((row) => row.body)).toEqual([
      "From a fast clock.",
      "thanks",
      "Hi!",
    ]);
    expect(rows.at(-2)!.createdAt.getTime()).toBeGreaterThan(ahead.getTime());
  });
});
