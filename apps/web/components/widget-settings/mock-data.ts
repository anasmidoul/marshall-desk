/**
 * Mock data for the widget settings page: suggested questions and the
 * preview's sample exchange, until the agent milestone generates them.
 * Widget settings and knowledge sources are real (`dashboard.settings.*`,
 * `dashboard.knowledge.*`).
 */

/** The preview's "After a message" state. */
export const MOCK_PREVIEW_EXCHANGE = {
  question: "How long does shipping take?",
  answer: "Orders ship within two working days and arrive in three to five.",
};

export const MOCK_SUGGESTED_QUESTIONS = [
  "How long does shipping take?",
  "Can I return an item?",
  "What are your opening hours?",
  "Do you ship internationally?",
];
