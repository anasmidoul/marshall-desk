// Conversation logic behind `widget.conversation`, `widget.sendMessage` and
// `widget.requestHuman` (PRD "Flow B", "Flow C"). Every function takes the
// workspace-scoped client and the visitor from the verified visitor JWT.
//
// The write functions return the messages they created so a "publish after
// commit" step (realtime, milestone 2 PR 3) can run once the transaction is
// done.
import type { WorkspaceDb, WorkspaceTx } from "@marshal-desk/db";
import {
  canRequestHuman,
  type ConversationMessage,
  type ConversationState,
  initialState,
  isAgentOn,
  transition,
  visitorMessage,
  WAITING_NOTICE,
} from "@marshal-desk/shared";

import { MESSAGE_SELECT, toMessage } from "../messages";

/**
 * Whether the workspace has a Ready knowledge source (PRD "Agent on and
 * off"). Production uses `readySourceExists`; tests may inject another
 * answer to exercise either path without ingesting anything.
 */
export type HasReadySource = (tx: WorkspaceTx) => Promise<boolean>;

/** The real check: at least one of the workspace's sources is Ready. */
export const readySourceExists: HasReadySource = async (tx) =>
  (await tx.knowledgeSource.findFirst({
    where: { status: "ready" },
    select: { id: true },
  })) !== null;

/** Always "no Ready source": the agent is off whatever the switch says. */
export const noReadySource: HasReadySource = async () => false;

export type VisitorScope = {
  db: WorkspaceDb;
  workspaceId: string;
  visitorId: string;
  /** From the token's `cid`; may be Closed, or (if forged elsewhere) not this visitor's. */
  conversationId: string | null;
};

export type WidgetConversation = {
  conversation: { id: string; state: ConversationState } | null;
  messages: ConversationMessage[];
};

const CONVERSATION_SELECT = { id: true, state: true } as const;

async function messagesOf(
  tx: WorkspaceTx,
  conversationId: string,
): Promise<ConversationMessage[]> {
  const rows = await tx.message.findMany({
    where: { conversationId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: MESSAGE_SELECT,
  });
  return rows.map(toMessage);
}

async function agentOnFor(
  tx: WorkspaceTx,
  workspaceId: string,
  hasReadySource: HasReadySource,
) {
  const workspace = await tx.workspace.findUniqueOrThrow({
    where: { id: workspaceId },
    select: { agentEnabled: true, greeting: true },
  });
  const agentOn = isAgentOn({
    agentEnabled: workspace.agentEnabled,
    hasReadySource: await hasReadySource(tx),
  });
  return { agentOn, greeting: workspace.greeting };
}

/** Whether the agent is on now: the switch is on and a source is Ready. */
export async function agentIsOn(
  db: WorkspaceTx,
  workspaceId: string,
  hasReadySource: HasReadySource = readySourceExists,
): Promise<boolean> {
  return (await agentOnFor(db, workspaceId, hasReadySource)).agentOn;
}

/** The conversation the token names, only if it is this visitor's (Closed included). */
export async function readConversation(
  scope: VisitorScope,
): Promise<WidgetConversation> {
  if (!scope.conversationId) return { conversation: null, messages: [] };
  const { db } = scope;
  const conversation = await db.conversation.findFirst({
    where: { id: scope.conversationId, visitorId: scope.visitorId },
    select: CONVERSATION_SELECT,
  });
  if (!conversation) return { conversation: null, messages: [] };
  return { conversation, messages: await messagesOf(db, conversation.id) };
}

export type SendResult = WidgetConversation & {
  conversation: { id: string; state: ConversationState };
  /** The messages this call wrote, oldest first (to publish after commit). */
  created: ConversationMessage[];
  /** Whether the conversation differs from the token's `cid` (reissue the token). */
  conversationChanged: boolean;
};

/** Postgres unique violation, as Prisma reports it (P2002). */
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "P2002"
  );
}

/**
 * Appends a visitor message: to the token's conversation if it is open and
 * this visitor's, else to the visitor's open conversation (another tab may
 * have started one), else to a new conversation that opens with the
 * greeting, then this message, then the Waiting notice when the agent is off.
 */
export async function sendVisitorMessage(
  scope: VisitorScope,
  body: string,
  hasReadySource: HasReadySource = readySourceExists,
): Promise<SendResult> {
  // Two first messages at once (two tabs) both try to create a conversation;
  // the partial unique index lets one win and the loser retries, appending to
  // the winner's. A failed statement aborts a Postgres transaction, so the
  // whole transaction is retried.
  for (let attempt = 0; ; attempt++) {
    try {
      return await scope.db.transaction((tx) =>
        appendInTransaction(tx, scope, body, hasReadySource),
      );
    } catch (error) {
      if (attempt < 2 && isUniqueViolation(error)) continue;
      throw error;
    }
  }
}

async function appendInTransaction(
  tx: WorkspaceTx,
  scope: VisitorScope,
  body: string,
  hasReadySource: HasReadySource,
): Promise<SendResult> {
  const now = new Date();
  const activity = { lastActivityAt: now, lastVisitorMessageAt: now };

  // Locks the open conversation's row while it is confirmed open, so a
  // concurrent close waits for this message (or this sees it Closed).
  const touchOpen = async (where: { id?: string }) => {
    const [row] = await tx.conversation.updateManyAndReturn({
      where: { ...where, visitorId: scope.visitorId, state: { not: "closed" } },
      data: activity,
      select: CONVERSATION_SELECT,
    });
    return row ?? null;
  };

  let conversation = scope.conversationId
    ? await touchOpen({ id: scope.conversationId })
    : null;
  if (visitorMessage(conversation?.state ?? null).startsNewConversation) {
    conversation = await touchOpen({});
  }

  if (conversation) {
    // The row is locked now. A save that held the lock first (an agent reply,
    // an owner reply) may carry a later timestamp than `now`, taken before
    // the wait: this message goes after the latest one, so the thread order
    // follows the commit order.
    const latest = await tx.message.findFirst({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    const createdAt = new Date(
      Math.max(now.getTime(), (latest?.createdAt.getTime() ?? 0) + 1),
    );
    if (createdAt.getTime() !== now.getTime()) {
      await tx.conversation.updateMany({
        where: { id: conversation.id },
        data: { lastActivityAt: createdAt, lastVisitorMessageAt: createdAt },
      });
    }
    const message = await tx.message.create({
      data: {
        workspaceId: scope.workspaceId,
        conversationId: conversation.id,
        sender: "visitor",
        body,
        createdAt,
      },
      select: MESSAGE_SELECT,
    });
    return {
      conversation,
      messages: await messagesOf(tx, conversation.id),
      created: [toMessage(message)],
      conversationChanged: conversation.id !== scope.conversationId,
    };
  }

  const { agentOn, greeting } = await agentOnFor(
    tx,
    scope.workspaceId,
    hasReadySource,
  );
  const start = initialState(agentOn);
  const created = await tx.conversation.create({
    data: {
      workspaceId: scope.workspaceId,
      visitorId: scope.visitorId,
      state: start.state,
      createdAt: now,
      ...activity,
    },
    select: CONVERSATION_SELECT,
  });

  // Explicit, increasing timestamps keep the history in this order.
  const at = (step: number) => new Date(now.getTime() + step);
  const rows = [
    { sender: "agent" as const, body: greeting, createdAt: at(0) },
    { sender: "visitor" as const, body, createdAt: at(1) },
    ...(start.waitingNotice
      ? [
          {
            sender: "system" as const,
            body: WAITING_NOTICE,
            event: "waiting" as const,
            createdAt: at(2),
          },
        ]
      : []),
  ];
  const inserted = await tx.message.createManyAndReturn({
    data: rows.map((row) => ({
      ...row,
      workspaceId: scope.workspaceId,
      conversationId: created.id,
    })),
    select: MESSAGE_SELECT,
  });
  const messages = inserted
    .map(toMessage)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return {
    conversation: created,
    messages,
    created: messages,
    conversationChanged: true,
  };
}

export type RequestHumanResult =
  | (WidgetConversation & {
      conversation: { id: string; state: ConversationState };
      created: ConversationMessage[];
    })
  | { invalid: true };

/**
 * "Talk to a human": Agent → Waiting with the Waiting notice, for the
 * visitor's open conversation. Offered only while the agent is on; before
 * the first message there is no conversation to hand off.
 */
export async function requestHuman(
  scope: VisitorScope,
  hasReadySource: HasReadySource = readySourceExists,
): Promise<RequestHumanResult> {
  return scope.db.transaction(async (tx) => {
    const { agentOn } = await agentOnFor(tx, scope.workspaceId, hasReadySource);
    const conversation = await tx.conversation.findFirst({
      where: { visitorId: scope.visitorId, state: { not: "closed" } },
      select: CONVERSATION_SELECT,
    });
    if (
      !conversation ||
      !canRequestHuman({ agentOn, state: conversation.state })
    ) {
      return { invalid: true as const };
    }

    const now = new Date();
    const next = transition(conversation.state, "handoff");
    // Only from the state just read: a concurrent takeover or close wins.
    const moved = await tx.conversation.updateManyAndReturn({
      where: { id: conversation.id, state: conversation.state },
      data: { state: next, lastActivityAt: now },
      select: CONVERSATION_SELECT,
    });
    if (moved.length === 0) return { invalid: true as const };

    const notice = await tx.message.create({
      data: {
        workspaceId: scope.workspaceId,
        conversationId: conversation.id,
        sender: "system",
        body: WAITING_NOTICE,
        event: "waiting",
        createdAt: now,
      },
      select: MESSAGE_SELECT,
    });
    return {
      conversation: moved[0]!,
      messages: await messagesOf(tx, conversation.id),
      created: [toMessage(notice)],
    };
  });
}
