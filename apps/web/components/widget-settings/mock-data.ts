/**
 * Mock data for the widget settings page. Everything here is frontend-only
 * and will be replaced by `dashboard.*` oRPC procedures; the shapes follow
 * the PRD data model (Workspace, AllowedDomain, KnowledgeSource).
 */
import type { WidgetColor, WidgetPosition } from "@/components/widget/types";

/** The saved widget settings (Workspace columns in the PRD). */
export type WidgetSettings = {
  color: WidgetColor;
  position: WidgetPosition;
  /** The owner's switch; the agent is on only if a knowledge source is also Ready. */
  agentEnabled: boolean;
  agentName: string;
  /**
   * The uploaded avatar. Locally a `File` shown through an object URL; with
   * the real API this becomes an uploaded object's URL.
   */
  avatar: File | null;
  greeting: string;
};

export type KnowledgeSourceStatus = "processing" | "ready" | "failed";

export type KnowledgeSource = {
  id: string;
  type: "file" | "text";
  /** File name for files; the owner's title for text sources. */
  title: string;
  /** Bytes for files, characters for text sources. */
  size: number;
  addedAt: Date;
  status: KnowledgeSourceStatus;
  /** Set when status is "failed". */
  failureReason?: string;
  /** The body of a text source (editable); files keep only their object. */
  text?: string;
  /** Mock only: when simulated processing started (epoch ms). */
  processingStartedAt?: number;
};

export const LIMITS = {
  agentName: 40,
  greeting: 300,
  avatarBytes: 2 * 1024 * 1024,
  knowledgeFileBytes: 10 * 1024 * 1024,
  textSourceTitle: 120,
  textSourceChars: 50_000,
} as const;

/** Simulated ingestion time for a newly added source. */
export const MOCK_PROCESSING_MS = 3500;

export function defaultWidgetSettings(workspaceName: string): WidgetSettings {
  return {
    color: "blue",
    position: "bottom-right",
    agentEnabled: true,
    agentName: `${workspaceName} Assistant`.slice(0, LIMITS.agentName),
    avatar: null,
    greeting: `Hi! Ask me anything about ${workspaceName}.`,
  };
}

/** Placeholder until the production domain is decided. */
export const MOCK_WIDGET_SCRIPT_URL = "https://marshalldesk.app/widget.js";

/** The preview's "After a message" state. */
export const MOCK_PREVIEW_EXCHANGE = {
  question: "How long does shipping take?",
  answer: "Orders ship within two working days and arrive in three to five.",
};

/** A public random identifier, not a database ID. */
export const MOCK_WIDGET_KEY = "wk_7f3k9q2xm4vb8n1p";

export const MOCK_SUGGESTED_QUESTIONS = [
  "How long does shipping take?",
  "Can I return an item?",
  "What are your opening hours?",
  "Do you ship internationally?",
];

const OPENING_HOURS = `We're open Monday to Friday, 9:00 to 18:00, and Saturday, 10:00 to 16:00. We're closed on Sundays and public holidays.

Orders placed after 15:00 ship the next working day.`;

export function mockKnowledgeSources(): KnowledgeSource[] {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.now();
  return [
    {
      id: "ks_1",
      type: "file",
      title: "Shipping and returns.pdf",
      size: 284_000,
      addedAt: new Date(now - 6 * day),
      status: "ready",
    },
    {
      id: "ks_2",
      type: "text",
      title: "Opening hours",
      text: OPENING_HOURS,
      size: OPENING_HOURS.length,
      addedAt: new Date(now - 3 * day),
      status: "ready",
    },
    {
      id: "ks_3",
      type: "file",
      title: "Scanned price list.pdf",
      size: 1_920_000,
      addedAt: new Date(now - 1 * day),
      status: "failed",
      failureReason: "No readable text found",
    },
  ];
}

/** Empty: a new workspace has no allowed domains yet. */
export const MOCK_ALLOWED_DOMAINS: string[] = [];
