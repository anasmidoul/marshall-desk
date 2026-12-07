import type { ConversationState } from "./states";

/**
 * The conversation state machine (PRD "Flow C", GLOSSARY "Conversation
 * state"). Pure: callers load the current state, ask for the next one, and
 * write it in the same transaction as the messages it implies.
 */

/** The system message a visitor sees when a conversation starts in Waiting. */
export const WAITING_NOTICE =
  "You'll be connected to a human shortly. It can take a bit, so please wait.";

export const OPEN_STATES = [
  "agent",
  "waiting",
  "human",
] as const satisfies readonly ConversationState[];

export type OpenConversationState = (typeof OPEN_STATES)[number];

export function isOpen(
  state: ConversationState,
): state is OpenConversationState {
  return state !== "closed";
}

/** The system line both sides see after a Hand back. */
export function handBackNotice(agentName: string): string {
  return `You're now chatting with ${agentName}`;
}

/**
 * The agent is on when the owner's switch is on AND at least one knowledge
 * source is Ready (PRD "Agent on and off").
 */
export function isAgentOn(input: {
  agentEnabled: boolean;
  hasReadySource: boolean;
}): boolean {
  return input.agentEnabled && input.hasReadySource;
}

/** Where a new conversation starts, and whether it opens with the Waiting notice. */
export function initialState(agentOn: boolean): {
  state: OpenConversationState;
  waitingNotice: boolean;
} {
  return agentOn
    ? { state: "agent", waitingNotice: false }
    : { state: "waiting", waitingNotice: true };
}

export type ConversationAction =
  /** Agent → Waiting: the visitor asks for a human ("Talk to a human"), or the agent can't answer. */
  | "handoff"
  /** Agent or Waiting → Human: the owner takes over (an owner reply implies it). */
  | "takeover"
  /** Waiting or Human → Agent: the owner hands the conversation back (only while the agent is on). */
  | "handBack"
  /** Any open state → Closed. */
  | "close";

const TRANSITIONS: Record<
  ConversationAction,
  Partial<Record<ConversationState, ConversationState>>
> = {
  handoff: { agent: "waiting" },
  takeover: { agent: "human", waiting: "human" },
  handBack: { waiting: "agent", human: "agent" },
  close: { agent: "closed", waiting: "closed", human: "closed" },
};

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: ConversationState,
    readonly action: ConversationAction,
  ) {
    super(`Can't ${action} a conversation in ${from}.`);
    this.name = "InvalidTransitionError";
  }
}

/** The next state, or null when the action doesn't apply in `from`. */
export function nextState(
  from: ConversationState,
  action: ConversationAction,
): ConversationState | null {
  return TRANSITIONS[action][from] ?? null;
}

/** Like `nextState`, but throws for an action that doesn't apply. */
export function transition(
  from: ConversationState,
  action: ConversationAction,
): ConversationState {
  const next = nextState(from, action);
  if (next === null) throw new InvalidTransitionError(from, action);
  return next;
}

/**
 * An owner reply: in Agent or Waiting it is a Takeover (the system "takeover"
 * line comes first); in Human it just adds the message; in Closed it is refused.
 */
export function ownerReply(from: ConversationState): {
  state: ConversationState;
  takeover: boolean;
} {
  if (from === "human") return { state: "human", takeover: false };
  return { state: transition(from, "takeover"), takeover: true };
}

/**
 * A visitor message: saved in any open state (in Agent with no agent pipeline
 * nothing else happens; the owner can take over). After Closed it starts a
 * new conversation instead.
 */
export function visitorMessage(from: ConversationState | null): {
  startsNewConversation: boolean;
} {
  return { startsNewConversation: from === null || from === "closed" };
}

/**
 * "Talk to a human" is offered only while the agent is on and the
 * conversation is with it. Before the first message (`null`) there is no
 * conversation to hand off.
 */
export function canRequestHuman(input: {
  agentOn: boolean;
  state: ConversationState | null;
}): boolean {
  return input.agentOn && input.state === "agent";
}

/**
 * Hand back is offered for a Waiting or Human conversation, and only while
 * the agent is on (PRD "Agent on and off": unavailable while it's off).
 */
export function canHandBack(input: {
  agentOn: boolean;
  state: ConversationState;
}): boolean {
  return input.agentOn && nextState(input.state, "handBack") !== null;
}
