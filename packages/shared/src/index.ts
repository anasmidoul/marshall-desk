/** Conversation states, as defined in GLOSSARY.md. */
export const CONVERSATION_STATES = [
  "agent",
  "waiting",
  "human",
  "closed",
] as const;

export type ConversationState = (typeof CONVERSATION_STATES)[number];
