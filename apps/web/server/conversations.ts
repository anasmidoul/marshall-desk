// The dashboard inbox (`dashboard.conversations.*`). Every procedure runs
// behind requireWorkspace: the workspace comes only from the owner's
// membership, and all reads and writes go through the workspace-scoped client
// in `context.db`. A conversation of another workspace is indistinguishable
// from a missing one (CONVERSATION_NOT_FOUND).
import type {
  ConversationDetail,
  ConversationSummary,
} from "@marshal-desk/contract";
import type { WorkspaceDb, WorkspaceTx } from "@marshal-desk/db";
import {
  handBackNotice,
  InvalidTransitionError,
  ownerReply,
  transition,
  type ConversationMessage,
  type ConversationState,
} from "@marshal-desk/shared";

import { base } from "./base";
import type { Session } from "./context";
import { firstName, MESSAGE_SELECT, toMessage } from "./messages";
import { requireWorkspace } from "./middleware";
import { publicationsFor, publishAfterCommit } from "./realtime/events";
import { agentIsOn } from "./widget/conversation";

/** The list shows Waiting in full plus this many of the most recent others. */
const LIST_LIMIT = 200;

const CLOSED_NOTICE = "This conversation was closed.";

const takeoverNotice = (ownerFirstName: string) =>
  `${ownerFirstName} joined the conversation`;

/** Chat messages only: system lines aren't counted or previewed. */
const CHAT_MESSAGES = { sender: { not: "system" } } as const;

const SUMMARY_SELECT = {
  id: true,
  state: true,
  createdAt: true,
  lastActivityAt: true,
  closedAt: true,
  lastVisitorMessageAt: true,
  ownerReadAt: true,
  visitor: {
    select: {
      id: true,
      country: true,
      city: true,
      timezone: true,
      language: true,
      browser: true,
      os: true,
      pageUrl: true,
      referrer: true,
      createdAt: true,
      lastSeenAt: true,
    },
  },
  _count: { select: { messages: { where: CHAT_MESSAGES } } },
} as const;

/** Oldest first; the ID breaks ties between messages of one instant. */
type Order = "asc" | "desc";
const MESSAGE_ORDER: [{ createdAt: Order }, { id: Order }] = [
  { createdAt: "asc" },
  { id: "asc" },
];
const LATEST_FIRST: [{ createdAt: Order }, { id: Order }] = [
  { createdAt: "desc" },
  { id: "desc" },
];

const LIST_SELECT = {
  ...SUMMARY_SELECT,
  messages: {
    where: CHAT_MESSAGES,
    orderBy: LATEST_FIRST,
    take: 1,
    select: MESSAGE_SELECT,
  },
} as const;

const DETAIL_SELECT = {
  ...SUMMARY_SELECT,
  messages: { orderBy: MESSAGE_ORDER, select: MESSAGE_SELECT },
} as const;

type SummaryRow = {
  id: string;
  state: ConversationState;
  createdAt: Date;
  lastActivityAt: Date;
  closedAt: Date | null;
  lastVisitorMessageAt: Date | null;
  ownerReadAt: Date | null;
  visitor: {
    id: string;
    country: string | null;
    city: string | null;
    timezone: string | null;
    language: string | null;
    browser: string | null;
    os: string | null;
    pageUrl: string | null;
    referrer: string | null;
    createdAt: Date;
    lastSeenAt: Date;
  };
  _count: { messages: number };
};

function toSummary(
  row: SummaryRow,
  latestMessage: ConversationMessage | null,
): ConversationSummary {
  const { visitor } = row;
  return {
    id: row.id,
    state: row.state,
    visitor: {
      id: visitor.id,
      country: visitor.country,
      city: visitor.city,
      timezone: visitor.timezone,
      language: visitor.language,
      browser: visitor.browser,
      os: visitor.os,
      pageUrl: visitor.pageUrl,
      referrer: visitor.referrer,
      firstSeenAt: visitor.createdAt.toISOString(),
      lastSeenAt: visitor.lastSeenAt.toISOString(),
    },
    startedAt: row.createdAt.toISOString(),
    lastActivityAt: row.lastActivityAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
    latestMessage,
    // Unread: a visitor message newer than the owner's last read.
    unread:
      row.lastVisitorMessageAt !== null &&
      row.lastVisitorMessageAt > (row.ownerReadAt ?? new Date(0)),
    messageCount: row._count.messages,
  };
}

async function listConversations(
  db: WorkspaceDb,
): Promise<ConversationSummary[]> {
  // Waiting never times out and needs the owner, so it is listed in full
  // (up to the cap); the rest are the most recent. Two queries, no N+1.
  const order: [{ lastActivityAt: Order }, { id: Order }] = [
    { lastActivityAt: "desc" },
    { id: "desc" },
  ];
  const [waiting, others] = await Promise.all([
    db.conversation.findMany({
      where: { state: "waiting" },
      orderBy: order,
      take: LIST_LIMIT,
      select: LIST_SELECT,
    }),
    db.conversation.findMany({
      where: { state: { not: "waiting" } },
      orderBy: order,
      take: LIST_LIMIT,
      select: LIST_SELECT,
    }),
  ]);
  return [...waiting, ...others].map((row) => {
    const latest = row.messages[0];
    return toSummary(row, latest ? toMessage(latest) : null);
  });
}

/** One conversation with its full history, or null when it isn't in this workspace. */
async function loadDetail(
  db: WorkspaceTx,
  id: string,
): Promise<ConversationDetail | null> {
  const row = await db.conversation.findUnique({
    where: { id },
    select: DETAIL_SELECT,
  });
  if (!row) return null;
  const messages = row.messages.map(toMessage);
  const latest = messages.findLast((message) => message.sender !== "system");
  return { ...toSummary(row, latest ?? null), messages };
}

type Failures = {
  notFound: () => Error;
  invalidState: () => Error;
};

/**
 * What a mutation changed: the conversation after the commit and the
 * messages it created, published by `publishMove` after the commit.
 */
type MutationResult = {
  detail: ConversationDetail;
  messages: ConversationMessage[];
};

type MessageInput = {
  sender: "system" | "owner";
  body: string;
  event?: "takeover" | "closed" | "handback";
  authorUserId?: string;
  authorName?: string;
};

/**
 * Moves a conversation in one transaction: reads its state, asks `plan` for
 * the next state and the messages that go with it, then writes the state
 * only if nobody changed it meanwhile (a concurrent change is INVALID_STATE),
 * and the messages in order.
 */
async function moveConversation(
  { db, workspaceId }: { db: WorkspaceDb; workspaceId: string },
  id: string,
  fail: Failures,
  plan: (state: ConversationState) => {
    state: ConversationState;
    messages: MessageInput[];
    data?: { closedAt?: Date; ownerReadAt?: Date };
  },
  now = new Date(),
): Promise<MutationResult> {
  return db.transaction(async (tx) => {
    const current = await tx.conversation.findUnique({
      where: { id },
      select: { state: true },
    });
    if (!current) throw fail.notFound();

    let next: ReturnType<typeof plan>;
    try {
      next = plan(current.state);
    } catch (error) {
      if (error instanceof InvalidTransitionError) throw fail.invalidState();
      throw error;
    }

    const moved = await tx.conversation.updateMany({
      where: { id, state: current.state },
      data: { state: next.state, lastActivityAt: now, ...next.data },
    });
    if (moved.count === 0) throw fail.invalidState();

    // The update above locks the row: stamp the messages after it, and after
    // anything saved while we waited (an agent reply committed first), so the
    // thread order matches the commit order.
    const latest = await tx.message.findFirst({
      where: { conversationId: id },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    const at = Math.max(now.getTime(), (latest?.createdAt.getTime() ?? 0) + 1);

    const messages: ConversationMessage[] = [];
    for (const [index, message] of next.messages.entries()) {
      // One millisecond apart, so the thread order never depends on IDs.
      const createdAt = new Date(at + index);
      const row = await tx.message.create({
        data: {
          // The scoped client sets and checks it too; the type wants it.
          workspaceId,
          conversationId: id,
          sender: message.sender,
          body: message.body,
          event: message.event ?? null,
          authorUserId: message.authorUserId ?? null,
          authorName: message.authorName ?? null,
          createdAt,
        },
        select: MESSAGE_SELECT,
      });
      messages.push(toMessage(row));
    }

    const detail = await loadDetail(tx, id);
    if (!detail) throw fail.notFound();
    return { detail, messages };
  });
}

function takeoverMessage(session: Session): MessageInput {
  return {
    sender: "system",
    event: "takeover",
    body: takeoverNotice(firstName(session.user.name)),
  };
}

/**
 * Publishes a committed owner move: its messages, the state when it changed,
 * and the inbox activity previewing `latest` (the last created message).
 */
function publishMove(
  context: Parameters<typeof publishAfterCommit>[0] & { workspaceId: string },
  { detail, messages }: MutationResult,
  stateChanged: boolean,
) {
  const latest = messages.at(-1);
  if (!latest) return;
  publishAfterCommit(
    context,
    publicationsFor({
      workspaceId: context.workspaceId,
      conversationId: detail.id,
      messages,
      state: detail.state,
      lastActivityAt: detail.lastActivityAt,
      stateChanged,
      latestMessage: latest,
      created: false,
    }),
  );
}

const procedures = base.dashboard.conversations;

const list = procedures.list
  .use(requireWorkspace)
  .handler(({ context }) => listConversations(context.db));

const get = procedures.get
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const detail = await loadDetail(context.db, input.id);
    if (!detail) throw errors.CONVERSATION_NOT_FOUND();
    return detail;
  });

const reply = procedures.reply
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const { session } = context;
    const now = new Date();
    let stateChanged = false;
    const result = await moveConversation(
      context,
      input.id,
      {
        notFound: () => errors.CONVERSATION_NOT_FOUND(),
        invalidState: () => errors.INVALID_STATE(),
      },
      (state) => {
        // In Agent or Waiting the reply is a Takeover: its line comes first.
        const next = ownerReply(state);
        stateChanged = next.state !== state;
        const owner: MessageInput = {
          sender: "owner",
          body: input.body,
          authorUserId: session.user.id,
          authorName: firstName(session.user.name),
        };
        return {
          state: next.state,
          messages: next.takeover ? [takeoverMessage(session), owner] : [owner],
          // The owner has read what they replied to.
          data: { ownerReadAt: now },
        };
      },
      now,
    );
    publishMove(context, result, stateChanged);
    return result.detail;
  });

const takeOver = procedures.takeOver
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const result = await moveConversation(
      context,
      input.id,
      {
        notFound: () => errors.CONVERSATION_NOT_FOUND(),
        invalidState: () => errors.INVALID_STATE(),
      },
      (state) => ({
        state: transition(state, "takeover"),
        messages: [takeoverMessage(context.session)],
      }),
    );
    publishMove(context, result, true);
    return result.detail;
  });

const close = procedures.close
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const now = new Date();
    const result = await moveConversation(
      context,
      input.id,
      {
        notFound: () => errors.CONVERSATION_NOT_FOUND(),
        invalidState: () => errors.INVALID_STATE(),
      },
      (state) => ({
        state: transition(state, "close"),
        messages: [{ sender: "system", event: "closed", body: CLOSED_NOTICE }],
        data: { closedAt: now },
      }),
      now,
    );
    publishMove(context, result, true);
    return result.detail;
  });

/**
 * Hand back (Waiting or Human → Agent), only while the agent is on. The
 * agent waits for the visitor's next message; no run starts here.
 */
const handBack = procedures.handBack
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const exists = await context.db.conversation.count({
      where: { id: input.id },
    });
    if (exists === 0) throw errors.CONVERSATION_NOT_FOUND();
    if (!(await agentIsOn(context.db, context.workspaceId))) {
      throw errors.AGENT_OFF();
    }
    const { agentName } = await context.db.workspace.findUniqueOrThrow({
      where: { id: context.workspaceId },
      select: { agentName: true },
    });
    const result = await moveConversation(
      context,
      input.id,
      {
        notFound: () => errors.CONVERSATION_NOT_FOUND(),
        invalidState: () => errors.INVALID_STATE(),
      },
      (state) => ({
        state: transition(state, "handBack"),
        messages: [
          {
            sender: "system",
            event: "handback",
            body: handBackNotice(agentName),
          },
        ],
      }),
    );
    publishMove(context, result, true);
    return result.detail;
  });

/**
 * The knowledge chunks an agent answer was grounded in. Chunks replaced or
 * deleted since (source re-processed or removed) are counted as missing.
 */
const messageChunks = procedures.messageChunks
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const message = await context.db.message.findFirst({
      where: {
        id: input.messageId,
        conversationId: input.id,
        sender: "agent",
      },
      select: { chunkIds: true },
    });
    if (!message) throw errors.CONVERSATION_NOT_FOUND();
    if (message.chunkIds.length === 0) return { chunks: [], missing: 0 };
    const rows = await context.db.chunk.findMany({
      where: { id: { in: message.chunkIds } },
      select: {
        id: true,
        ordinal: true,
        text: true,
        sourceId: true,
        source: { select: { title: true } },
      },
    });
    // In the order the answer was given them (closest first).
    const byId = new Map(rows.map((row) => [row.id, row]));
    const chunks = message.chunkIds.flatMap((id) => {
      const row = byId.get(id);
      return row
        ? [
            {
              id: row.id,
              sourceId: row.sourceId,
              sourceTitle: row.source.title,
              ordinal: row.ordinal,
              text: row.text,
            },
          ]
        : [];
    });
    return { chunks, missing: message.chunkIds.length - chunks.length };
  });

const markRead = procedures.markRead
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const { count } = await context.db.conversation.updateMany({
      where: { id: input.id },
      data: { ownerReadAt: new Date() },
    });
    if (count === 0) throw errors.CONVERSATION_NOT_FOUND();
    return { ok: true as const };
  });

export const conversationsRouter = {
  conversations: {
    list,
    get,
    reply,
    takeOver,
    close,
    handBack,
    messageChunks,
    markRead,
  },
};
