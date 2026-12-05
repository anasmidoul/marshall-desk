/** Unit tests for the conversation state machine (packages/shared, PRD "Flow C"). */
import {
  canRequestHuman,
  CONVERSATION_STATES,
  initialState,
  InvalidTransitionError,
  isAgentOn,
  isOpen,
  nextState,
  ownerReply,
  transition,
  visitorMessage,
  WAITING_NOTICE,
  type ConversationState,
} from "@marshal-desk/shared";
import { describe, expect, it } from "vitest";

describe("agent on", () => {
  it("needs the switch on and a Ready knowledge source", () => {
    expect(isAgentOn({ agentEnabled: true, hasReadySource: true })).toBe(true);
    expect(isAgentOn({ agentEnabled: true, hasReadySource: false })).toBe(
      false,
    );
    expect(isAgentOn({ agentEnabled: false, hasReadySource: true })).toBe(
      false,
    );
  });
});

describe("a new conversation", () => {
  it("starts in Agent while the agent is on", () => {
    expect(initialState(true)).toEqual({
      state: "agent",
      waitingNotice: false,
    });
  });

  it("starts in Waiting with the notice while the agent is off", () => {
    expect(initialState(false)).toEqual({
      state: "waiting",
      waitingNotice: true,
    });
    expect(WAITING_NOTICE).toBe(
      "You'll be connected to a human shortly. It can take a bit, so please wait.",
    );
  });
});

describe("transitions", () => {
  const table: Array<
    [
      ConversationState,
      "handoff" | "takeover" | "close",
      ConversationState | null,
    ]
  > = [
    ["agent", "handoff", "waiting"],
    ["waiting", "handoff", null],
    ["human", "handoff", null],
    ["closed", "handoff", null],
    ["agent", "takeover", "human"],
    ["waiting", "takeover", "human"],
    ["human", "takeover", null],
    ["closed", "takeover", null],
    ["agent", "close", "closed"],
    ["waiting", "close", "closed"],
    ["human", "close", "closed"],
    ["closed", "close", null],
  ];

  it.each(table)("%s + %s → %s", (from, action, to) => {
    expect(nextState(from, action)).toBe(to);
    if (to === null) {
      expect(() => transition(from, action)).toThrow(InvalidTransitionError);
    } else {
      expect(transition(from, action)).toBe(to);
    }
  });

  it("never re-opens a closed conversation", () => {
    for (const action of ["handoff", "takeover", "close"] as const) {
      expect(nextState("closed", action)).toBeNull();
    }
  });

  it("knows which states are open", () => {
    expect(CONVERSATION_STATES.filter(isOpen)).toEqual([
      "agent",
      "waiting",
      "human",
    ]);
  });
});

describe("owner reply", () => {
  it("is a Takeover from Agent and Waiting", () => {
    expect(ownerReply("agent")).toEqual({ state: "human", takeover: true });
    expect(ownerReply("waiting")).toEqual({ state: "human", takeover: true });
  });

  it("just adds a message in Human", () => {
    expect(ownerReply("human")).toEqual({ state: "human", takeover: false });
  });

  it("is refused in Closed", () => {
    expect(() => ownerReply("closed")).toThrow(InvalidTransitionError);
  });
});

describe("visitor message", () => {
  it("starts a new conversation when there is none or it is Closed", () => {
    expect(visitorMessage(null).startsNewConversation).toBe(true);
    expect(visitorMessage("closed").startsNewConversation).toBe(true);
  });

  it("joins the open conversation in any open state (Agent included, with no pipeline)", () => {
    for (const state of ["agent", "waiting", "human"] as const) {
      expect(visitorMessage(state).startsNewConversation).toBe(false);
    }
  });
});

describe("talk to a human", () => {
  it("is offered only while the agent is on and the conversation is with it", () => {
    expect(canRequestHuman({ agentOn: true, state: "agent" })).toBe(true);
    expect(canRequestHuman({ agentOn: true, state: null })).toBe(false);
    expect(canRequestHuman({ agentOn: false, state: "agent" })).toBe(false);
    expect(canRequestHuman({ agentOn: false, state: null })).toBe(false);
    expect(canRequestHuman({ agentOn: true, state: "waiting" })).toBe(false);
    expect(canRequestHuman({ agentOn: true, state: "human" })).toBe(false);
  });
});
