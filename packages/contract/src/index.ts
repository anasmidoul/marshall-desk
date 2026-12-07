// oRPC contract (Zod input/output schemas + OpenAPI routes), implemented in
// apps/web/server. Procedures are added per milestone (see PRD.md).
import "@orpc/openapi/extensions/route";

import {
  conversationStateSchema,
  KNOWLEDGE_SOURCE_STATUSES,
  MESSAGE_MAX_LENGTH,
  messageSchema,
} from "@marshal-desk/shared";
import { oc } from "@orpc/contract";
import { z } from "zod";

/** Errors any owner (dashboard/onboarding) procedure can raise. */
const ownerErrors = {
  UNAUTHORIZED: { message: "Sign in to continue." },
  EMAIL_NOT_VERIFIED: { message: "Verify your email address to continue." },
} as const;

export const workspaceSchema = z.object({
  id: z.string(),
  name: z.string(),
});
export type WorkspaceSummary = z.infer<typeof workspaceSchema>;

const NAME_REQUIRED = "Enter your business name.";

/**
 * The owner's business name, shown to visitors in the widget. Trimmed, 1–60
 * characters, no control characters, and at least one visible character (a
 * name of only zero-width or other format characters counts as empty).
 */
export const workspaceNameSchema = z
  .string()
  .trim()
  .min(1, { message: NAME_REQUIRED, abort: true })
  .max(60, { message: "Use 60 characters or fewer.", abort: true })
  // No control, surrogate, private-use, unassigned, line/paragraph separator or
  // bidi-override characters (they can disguise how the name reads).
  .regex(/^[^\p{Cc}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}‪-‮⁦-⁩]*$/u, {
    message: "Use letters, numbers and punctuation only.",
    abort: true,
  })
  // At least one visible letter, number, punctuation mark or symbol; blank
  // fillers (Hangul, Braille) and lone combining marks don't count.
  .regex(/[\p{L}\p{N}\p{P}\p{S}](?<![ᅟᅠ⠀ㅤﾠ])/u, NAME_REQUIRED);

/** Unknown keys (such as a client-supplied workspaceId) are stripped. */
export const createWorkspaceInputSchema = z.object({
  name: workspaceNameSchema,
});

// ---------------------------------------------------------------------------
// Widget settings (dashboard Home). The limits are the spec for client and server.

export const WIDGET_COLORS = [
  "blue",
  "indigo",
  "violet",
  "pink",
  "red",
  "orange",
  "green",
  "slate",
] as const;
export const WIDGET_POSITIONS = ["bottom-left", "bottom-right"] as const;

export const WIDGET_LIMITS = {
  agentName: 40,
  greeting: 300,
  avatarBytes: 2 * 1024 * 1024,
  /** Allowed domains per workspace (localhost is implicit and not counted). */
  allowedDomains: 20,
  /** Suggested questions shown under the greeting, and the length of each. */
  suggestedQuestions: 4,
  suggestedQuestion: 120,
} as const;

export const AVATAR_CONTENT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

/** Single-line text: no control or bidi-override characters. */
const SAFE_LINE =
  /^[^\p{Cc}\p{Cs}\p{Co}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069]*$/u;
/** Multi-line text: as above, but newlines and tabs are allowed. */
const SAFE_TEXT =
  /^(?:[\n\t]|[^\p{Cc}\p{Cs}\p{Co}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069])*$/u;

export const agentNameSchema = z
  .string()
  .trim()
  .min(1, { message: "Give your agent a name.", abort: true })
  .max(WIDGET_LIMITS.agentName, {
    message: `Use ${WIDGET_LIMITS.agentName} characters or fewer.`,
    abort: true,
  })
  .regex(SAFE_LINE, "Use letters, numbers and punctuation only.");

export const greetingSchema = z
  .string()
  .trim()
  .min(1, { message: "Write a greeting.", abort: true })
  .max(WIDGET_LIMITS.greeting, {
    message: `Use ${WIDGET_LIMITS.greeting} characters or fewer.`,
    abort: true,
  })
  .regex(SAFE_TEXT, "Remove control characters from the greeting.");

export const widgetColorSchema = z.enum(WIDGET_COLORS);
export const widgetPositionSchema = z.enum(WIDGET_POSITIONS);

export const widgetSettingsSchema = z.object({
  agentName: z.string(),
  greeting: z.string(),
  color: widgetColorSchema,
  position: widgetPositionSchema,
  agentEnabled: z.boolean(),
  /** The switch is on AND a knowledge source is Ready: the agent answers new messages. */
  agentOn: z.boolean(),
  /** Public URL of the uploaded avatar, or null for the generated one. */
  avatarUrl: z.string().nullable(),
  /** Public random identifier used by the install snippet. */
  widgetKey: z.string(),
  /** Normalized hostnames, oldest first. localhost is implicit. */
  allowedDomains: z.array(z.string()),
});
export type WidgetSettingsData = z.infer<typeof widgetSettingsSchema>;

/** A partial patch; autosave sends only fields that changed and are valid. */
export const updateWidgetSettingsInputSchema = z
  .object({
    agentName: agentNameSchema,
    greeting: greetingSchema,
    color: widgetColorSchema,
    position: widgetPositionSchema,
    agentEnabled: z.boolean(),
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, "Nothing to save.");
export type UpdateWidgetSettingsInput = z.infer<
  typeof updateWidgetSettingsInputSchema
>;

// Suggested questions: generated from the knowledge base; the owner can edit
// them, after which they stop following the knowledge base until regenerated.

export const suggestedQuestionSchema = z
  .string()
  .trim()
  .min(1, { message: "Write a question or remove it.", abort: true })
  .max(WIDGET_LIMITS.suggestedQuestion, {
    message: `Use ${WIDGET_LIMITS.suggestedQuestion} characters or fewer.`,
    abort: true,
  })
  .regex(SAFE_LINE, "Use letters, numbers and punctuation only.");

export const suggestedQuestionsSchema = z.object({
  /** Up to four, in the order the widget shows them. */
  questions: z.array(z.string()),
  /** The owner changed them, so they no longer follow the knowledge base. */
  edited: z.boolean(),
});
export type SuggestedQuestionsData = z.infer<typeof suggestedQuestionsSchema>;

export const updateSuggestedQuestionsInputSchema = z.object({
  questions: z
    .array(suggestedQuestionSchema)
    .max(WIDGET_LIMITS.suggestedQuestions, {
      message: `Add up to ${WIDGET_LIMITS.suggestedQuestions} questions.`,
    }),
});
export type UpdateSuggestedQuestionsInput = z.infer<
  typeof updateSuggestedQuestionsInputSchema
>;

/** Raw domain input ("Example.com", "https://example.com/pricing"); the server normalizes it. */
export const domainInputSchema = z.object({
  domain: z
    .string()
    .trim()
    .min(1, "Enter a domain such as example.com.")
    .max(300),
});

export const avatarPresignInputSchema = z.object({
  contentType: z.enum(AVATAR_CONTENT_TYPES, {
    message: "Use a PNG, JPEG or WebP image.",
  }),
  size: z.number().int().positive().max(WIDGET_LIMITS.avatarBytes, {
    message: "That image is over 2 MB. Choose a smaller one.",
  }),
});

export const avatarPresignOutputSchema = z.object({
  key: z.string(),
  uploadUrl: z.string(),
  /** Headers the browser must send with the PUT (they are signed). */
  headers: z.record(z.string(), z.string()),
});

export const avatarConfirmInputSchema = z.object({ key: z.string().max(300) });

const dashboardErrors = {
  ...ownerErrors,
  NO_WORKSPACE: { message: "Create a workspace to continue." },
} as const;

// ---------------------------------------------------------------------------
// Knowledge base (dashboard Home). Sources live in the private `uploads` bucket.

export const KNOWLEDGE_LIMITS = {
  fileBytes: 10 * 1024 * 1024,
  fileName: 255,
  textTitle: 120,
  textChars: 50_000,
} as const;

/** Accepted file extensions and the content type each is stored with. */
export const KNOWLEDGE_FILE_TYPES = {
  pdf: "application/pdf",
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
} as const;
export type KnowledgeFileExtension = keyof typeof KNOWLEDGE_FILE_TYPES;

/** The lowercase extension of an accepted file name, or null. */
export function knowledgeFileExtension(
  fileName: string,
): KnowledgeFileExtension | null {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0) return null;
  const extension = fileName.slice(dot + 1).toLowerCase();
  return Object.hasOwn(KNOWLEDGE_FILE_TYPES, extension)
    ? (extension as KnowledgeFileExtension)
    : null;
}

export { KNOWLEDGE_SOURCE_STATUSES };

export const knowledgeSourceSchema = z.object({
  id: z.string(),
  type: z.enum(["file", "text"]),
  /** File name for files; the owner's title for text sources. */
  title: z.string(),
  /** Bytes for files, characters for text sources. */
  size: z.number().int(),
  status: z.enum(KNOWLEDGE_SOURCE_STATUSES),
  failureReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type KnowledgeSourceData = z.infer<typeof knowledgeSourceSchema>;

const FILE_TYPE_MESSAGE = "Use a PDF, Markdown or TXT file.";

export const knowledgeFileNameSchema = z
  .string()
  .trim()
  .min(1, FILE_TYPE_MESSAGE)
  .max(KNOWLEDGE_LIMITS.fileName, "Use a file name of 255 characters or fewer.")
  // No control characters or path separators in what is shown as the title.
  .regex(/^[^\p{Cc}/\\]*$/u, "Rename the file and try again.")
  .refine((name) => knowledgeFileExtension(name) !== null, FILE_TYPE_MESSAGE);

export const knowledgePresignInputSchema = z.object({
  fileName: knowledgeFileNameSchema,
  size: z
    .number()
    .int()
    .positive("That file is empty.")
    .max(KNOWLEDGE_LIMITS.fileBytes, "Files can be up to 10 MB."),
});

export const knowledgePresignOutputSchema = z.object({
  key: z.string(),
  uploadUrl: z.string(),
  /** Headers the browser must send with the PUT (they are signed). */
  headers: z.record(z.string(), z.string()),
});

export const knowledgeConfirmInputSchema = z.object({
  key: z.string().max(300),
  fileName: knowledgeFileNameSchema,
});

export const textSourceTitleSchema = z
  .string()
  .trim()
  .min(1, "Enter a title.")
  .max(KNOWLEDGE_LIMITS.textTitle, "Use 120 characters or fewer.");

export const textSourceTextSchema = z
  .string()
  .refine((text) => text.trim().length > 0, "Enter the text.")
  .refine(
    (text) => text.length <= KNOWLEDGE_LIMITS.textChars,
    "Text sources can be up to 50,000 characters.",
  );

export const textSourceInputSchema = z.object({
  title: textSourceTitleSchema,
  text: textSourceTextSchema,
});

const knowledgeSourceIdInputSchema = z.object({ id: z.uuid() });

/** A knowledge source with every chunk (passage) the agent can retrieve from it, in order. */
export const knowledgeSourceChunksSchema = z.object({
  id: z.string(),
  title: z.string(),
  type: z.enum(["file", "text"]),
  status: z.enum(KNOWLEDGE_SOURCE_STATUSES),
  chunks: z.array(
    z.object({ id: z.string(), ordinal: z.number().int(), text: z.string() }),
  ),
});
export type KnowledgeSourceChunks = z.infer<typeof knowledgeSourceChunksSchema>;

const knowledgeErrors = {
  ...dashboardErrors,
  KNOWLEDGE_SOURCE_NOT_FOUND: {
    message: "That source no longer exists.",
  },
  STORAGE_UNAVAILABLE: { message: "Uploads aren't available right now." },
} as const;

// ---------------------------------------------------------------------------
// Conversations: the widget (visitor JWT) and the dashboard inbox (owner).

/** A message body as typed: plain text, 1–4,000 characters after trimming. */
export const messageBodySchema = z
  .string()
  .trim()
  .min(1, { message: "Write a message.", abort: true })
  .max(MESSAGE_MAX_LENGTH, {
    message: `Messages can be up to ${MESSAGE_MAX_LENGTH.toLocaleString("en")} characters.`,
    abort: true,
  });

/** Anonymous facts about a visitor (GLOSSARY "Visitor details"). Never the IP. */
export const visitorDetailsSchema = z.object({
  id: z.string(),
  country: z.string().nullable(),
  city: z.string().nullable(),
  timezone: z.string().nullable(),
  language: z.string().nullable(),
  browser: z.string().nullable(),
  os: z.string().nullable(),
  pageUrl: z.string().nullable(),
  referrer: z.string().nullable(),
  firstSeenAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
});
export type VisitorDetails = z.infer<typeof visitorDetailsSchema>;

export const conversationSummarySchema = z.object({
  id: z.string(),
  state: conversationStateSchema,
  visitor: visitorDetailsSchema,
  startedAt: z.iso.datetime(),
  lastActivityAt: z.iso.datetime(),
  closedAt: z.iso.datetime().nullable(),
  latestMessage: messageSchema.nullable(),
  /** A visitor message arrived after the owner last opened it. */
  unread: z.boolean(),
  messageCount: z.number().int(),
});
export type ConversationSummary = z.infer<typeof conversationSummarySchema>;

export const conversationDetailSchema = conversationSummarySchema.extend({
  /** Full history, oldest first. */
  messages: z.array(messageSchema),
});
export type ConversationDetail = z.infer<typeof conversationDetailSchema>;

const conversationIdInputSchema = z.object({ id: z.uuid() });

/** One knowledge chunk an agent answer was grounded in, as the inbox shows it. */
export const usedChunkSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  sourceTitle: z.string(),
  ordinal: z.number().int(),
  text: z.string(),
});
export type UsedChunk = z.infer<typeof usedChunkSchema>;

export const messageChunksSchema = z.object({
  chunks: z.array(usedChunkSchema),
  /** Chunks the answer used that are gone since (source deleted or re-processed). */
  missing: z.number().int().min(0),
});
export type MessageChunks = z.infer<typeof messageChunksSchema>;

const conversationErrors = {
  ...dashboardErrors,
  CONVERSATION_NOT_FOUND: { message: "That conversation doesn't exist." },
  INVALID_STATE: {
    message: "That conversation has moved on. Refresh to see where it is.",
  },
  AGENT_OFF: {
    message:
      "The agent is off. Switch it on and add a Ready knowledge source to hand conversations back.",
  },
} as const;

/** The public widget configuration the embed renders (no secrets, no IDs beyond what it needs). */
export const publicWidgetConfigSchema = z.object({
  workspaceName: z.string(),
  agentName: z.string(),
  greeting: z.string(),
  color: widgetColorSchema,
  position: widgetPositionSchema,
  avatarUrl: z.string().nullable(),
  /** Switch on AND a Ready knowledge source (milestone 3); false for now. */
  agentOn: z.boolean(),
  /** Up to four, shown under the greeting while the agent is on. */
  suggestedQuestions: z.array(z.string()),
});
export type PublicWidgetConfig = z.infer<typeof publicWidgetConfigSchema>;

const widgetKeySchema = z.string().regex(/^[A-Za-z0-9_-]{24}$/);
/** 32 random bytes, base64url (43 characters); generated by the server. */
const visitorKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const originSchema = z.string().max(300);

export const widgetSessionInputSchema = z.object({
  widgetKey: widgetKeySchema,
  /** The key kept in the widget's local storage; omitted on first visit. */
  visitorKey: visitorKeySchema.optional(),
  /** The host page's origin, reported by the loader (`/widget.js`). */
  hostOrigin: originSchema.optional(),
  /** The origin of the embed page's Referer (the host page), captured by the server when it rendered the iframe. */
  referrerOrigin: originSchema.optional(),
  details: z
    .object({
      timezone: z.string().max(100).optional(),
      language: z.string().max(100).optional(),
      pageUrl: z.string().max(2000).optional(),
      referrer: z.string().max(2000).optional(),
    })
    .default({}),
});

export const visitorTokenSchema = z.object({
  token: z.string(),
  expiresAt: z.iso.datetime(),
});

export const widgetSessionOutputSchema = visitorTokenSchema.extend({
  /** Store it: it is the visitor's long-term identity on this browser. */
  visitorKey: z.string(),
  visitorId: z.string(),
  conversationId: z.string().nullable(),
});

export const widgetConversationSchema = z.object({
  conversation: z
    .object({ id: z.string(), state: conversationStateSchema })
    .nullable(),
  messages: z.array(messageSchema),
});

/** A short-lived owner room ticket for the realtime Worker (ADR 0007). */
export const roomTicketSchema = z.object({
  token: z.string(),
  /** Connect before this (about 60 s). */
  expiresAt: z.iso.datetime(),
  /** Room name: the workspace ID, or `<workspaceId>.<conversationId>`. */
  room: z.string(),
  party: z.enum(["workspace", "conversation"]),
});
export type RoomTicket = z.infer<typeof roomTicketSchema>;

const visitorErrors = {
  VISITOR_UNAUTHORIZED: {
    message: "This conversation expired. Reload to continue.",
  },
} as const;

export const contract = {
  onboarding: {
    createWorkspace: oc
      .route({
        method: "POST",
        path: "/onboarding/workspace",
        summary: "Create the signed-in owner's workspace",
        description:
          "Idempotent: an owner has one workspace, and a repeated call returns it.",
        tags: ["Onboarding"],
      })
      .errors(ownerErrors)
      .input(createWorkspaceInputSchema)
      .output(workspaceSchema),
  },
  dashboard: {
    workspace: {
      get: oc
        .route({
          method: "GET",
          path: "/dashboard/workspace",
          summary: "Get the signed-in owner's workspace",
          tags: ["Dashboard"],
        })
        .errors(dashboardErrors)
        .output(workspaceSchema),
    },
    settings: {
      get: oc
        .route({
          method: "GET",
          path: "/dashboard/settings",
          summary: "Get the widget settings",
          tags: ["Widget settings"],
        })
        .errors(dashboardErrors)
        .output(widgetSettingsSchema),
      update: oc
        .route({
          method: "PATCH",
          path: "/dashboard/settings",
          summary: "Update some widget settings",
          description:
            "A partial patch: only the fields sent change. Returns the saved settings.",
          tags: ["Widget settings"],
        })
        .errors(dashboardErrors)
        .input(updateWidgetSettingsInputSchema)
        .output(widgetSettingsSchema),
    },
    suggestedQuestions: {
      get: oc
        .route({
          method: "GET",
          path: "/dashboard/suggested-questions",
          summary: "Get the suggested questions",
          description:
            "Generated from the Ready knowledge sources. When those changed and the owner hasn't edited the questions, they're regenerated first.",
          tags: ["Widget settings"],
        })
        .errors(dashboardErrors)
        .output(suggestedQuestionsSchema),
      update: oc
        .route({
          method: "PUT",
          path: "/dashboard/suggested-questions",
          summary: "Replace the suggested questions with the owner's own",
          description:
            "Edited questions stop following the knowledge base until regenerated.",
          tags: ["Widget settings"],
        })
        .errors(dashboardErrors)
        .input(updateSuggestedQuestionsInputSchema)
        .output(suggestedQuestionsSchema),
      regenerate: oc
        .route({
          method: "POST",
          path: "/dashboard/suggested-questions/regenerate",
          summary:
            "Generate the suggested questions from the knowledge base again",
          description:
            "Drops the owner's edits; the questions follow the knowledge base again.",
          tags: ["Widget settings"],
        })
        .errors({
          ...dashboardErrors,
          GENERATION_FAILED: {
            message: "Couldn't generate questions right now. Try again.",
          },
        })
        .output(suggestedQuestionsSchema),
    },
    domains: {
      add: oc
        .route({
          method: "POST",
          path: "/dashboard/domains",
          summary: "Add an allowed domain",
          description:
            "Normalized to a hostname. localhost is always allowed and can't be added.",
          tags: ["Widget settings"],
        })
        .errors({
          ...dashboardErrors,
          INVALID_DOMAIN: { message: "Enter a domain such as example.com." },
          DOMAIN_EXISTS: { message: "That domain is already on the list." },
          DOMAIN_LIMIT: {
            message: `You can add up to ${WIDGET_LIMITS.allowedDomains} domains.`,
          },
        })
        .input(domainInputSchema)
        .output(widgetSettingsSchema),
      remove: oc
        .route({
          method: "DELETE",
          path: "/dashboard/domains",
          summary: "Remove an allowed domain",
          tags: ["Widget settings"],
        })
        .errors(dashboardErrors)
        .input(domainInputSchema)
        .output(widgetSettingsSchema),
    },
    conversations: {
      list: oc
        .route({
          method: "GET",
          path: "/dashboard/conversations",
          summary: "List conversations",
          description:
            "Waiting first, then newest activity first. Each has its latest message.",
          tags: ["Inbox"],
        })
        .errors(dashboardErrors)
        .output(z.array(conversationSummarySchema)),
      get: oc
        .route({
          method: "GET",
          path: "/dashboard/conversations/{id}",
          summary: "Get a conversation with its full history",
          tags: ["Inbox"],
        })
        .errors(conversationErrors)
        .input(conversationIdInputSchema)
        .output(conversationDetailSchema),
      reply: oc
        .route({
          method: "POST",
          path: "/dashboard/conversations/{id}/reply",
          summary: "Reply as the owner",
          description:
            "In Agent or Waiting this is a Takeover: the conversation moves to Human first.",
          tags: ["Inbox"],
        })
        .errors(conversationErrors)
        .input(conversationIdInputSchema.extend({ body: messageBodySchema }))
        .output(conversationDetailSchema),
      takeOver: oc
        .route({
          method: "POST",
          path: "/dashboard/conversations/{id}/take-over",
          summary: "Take over (Agent or Waiting → Human)",
          tags: ["Inbox"],
        })
        .errors(conversationErrors)
        .input(conversationIdInputSchema)
        .output(conversationDetailSchema),
      close: oc
        .route({
          method: "POST",
          path: "/dashboard/conversations/{id}/close",
          summary: "Close a conversation",
          tags: ["Inbox"],
        })
        .errors(conversationErrors)
        .input(conversationIdInputSchema)
        .output(conversationDetailSchema),
      handBack: oc
        .route({
          method: "POST",
          path: "/dashboard/conversations/{id}/hand-back",
          summary: "Hand back to the agent (Waiting or Human → Agent)",
          description:
            "Refused while the agent is off. The agent answers the visitor's next message.",
          tags: ["Inbox"],
        })
        .errors(conversationErrors)
        .input(conversationIdInputSchema)
        .output(conversationDetailSchema),
      messageChunks: oc
        .route({
          method: "GET",
          path: "/dashboard/conversations/{id}/messages/{messageId}/chunks",
          summary: "The knowledge chunks an agent answer used",
          tags: ["Inbox"],
        })
        .errors(conversationErrors)
        .input(conversationIdInputSchema.extend({ messageId: z.uuid() }))
        .output(messageChunksSchema),
      markRead: oc
        .route({
          method: "POST",
          path: "/dashboard/conversations/{id}/read",
          summary: "Mark a conversation as read",
          tags: ["Inbox"],
        })
        .errors(conversationErrors)
        .input(conversationIdInputSchema)
        .output(z.object({ ok: z.literal(true) })),
    },
    realtime: {
      ticket: oc
        .route({
          method: "POST",
          path: "/dashboard/realtime/ticket",
          summary: "Mint a room ticket for the realtime Worker",
          description:
            "Without conversationId: the workspace room. With it: that conversation's room, after checking it belongs to the workspace.",
          tags: ["Realtime"],
        })
        .errors(conversationErrors)
        .input(z.object({ conversationId: z.uuid().optional() }).default({}))
        .output(roomTicketSchema),
    },
    avatar: {
      presign: oc
        .route({
          method: "POST",
          path: "/dashboard/avatar/presign",
          summary: "Get a presigned upload URL for a new agent avatar",
          tags: ["Widget settings"],
        })
        .errors({
          ...dashboardErrors,
          STORAGE_UNAVAILABLE: {
            message: "Uploads aren't available right now.",
          },
        })
        .input(avatarPresignInputSchema)
        .output(avatarPresignOutputSchema),
      confirm: oc
        .route({
          method: "POST",
          path: "/dashboard/avatar/confirm",
          summary: "Check an uploaded avatar and make it the agent's avatar",
          tags: ["Widget settings"],
        })
        .errors({
          ...dashboardErrors,
          INVALID_AVATAR: {
            message: "Use a PNG, JPEG or WebP image up to 2 MB.",
          },
          STORAGE_UNAVAILABLE: {
            message: "Uploads aren't available right now.",
          },
        })
        .input(avatarConfirmInputSchema)
        .output(widgetSettingsSchema),
      remove: oc
        .route({
          method: "DELETE",
          path: "/dashboard/avatar",
          summary: "Remove the agent avatar (back to the generated one)",
          tags: ["Widget settings"],
        })
        .errors(dashboardErrors)
        .output(widgetSettingsSchema),
    },
    knowledge: {
      list: oc
        .route({
          method: "GET",
          path: "/dashboard/knowledge",
          summary: "List the knowledge sources, newest first",
          tags: ["Knowledge base"],
        })
        .errors(dashboardErrors)
        .output(z.array(knowledgeSourceSchema)),
      presignFile: oc
        .route({
          method: "POST",
          path: "/dashboard/knowledge/files/presign",
          summary: "Get a presigned upload URL for a knowledge file",
          tags: ["Knowledge base"],
        })
        .errors(knowledgeErrors)
        .input(knowledgePresignInputSchema)
        .output(knowledgePresignOutputSchema),
      confirmFile: oc
        .route({
          method: "POST",
          path: "/dashboard/knowledge/files/confirm",
          summary: "Check an uploaded file and add it as a knowledge source",
          description:
            "A file with the same name as an existing file source replaces it.",
          tags: ["Knowledge base"],
        })
        .errors({
          ...knowledgeErrors,
          INVALID_FILE: {
            message: "Use a PDF, Markdown or TXT file up to 10 MB.",
          },
        })
        .input(knowledgeConfirmInputSchema)
        .output(knowledgeSourceSchema),
      createText: oc
        .route({
          method: "POST",
          path: "/dashboard/knowledge/texts",
          summary: "Add a text source",
          tags: ["Knowledge base"],
        })
        .errors(knowledgeErrors)
        .input(textSourceInputSchema)
        .output(knowledgeSourceSchema),
      chunks: oc
        .route({
          method: "GET",
          path: "/dashboard/knowledge/{id}/chunks",
          summary: "A knowledge source and its chunks, in order",
          tags: ["Knowledge base"],
        })
        .errors(knowledgeErrors)
        .input(knowledgeSourceIdInputSchema)
        .output(knowledgeSourceChunksSchema),
      getText: oc
        .route({
          method: "GET",
          path: "/dashboard/knowledge/texts/{id}",
          summary: "A text source's title and text, for editing",
          tags: ["Knowledge base"],
        })
        .errors(knowledgeErrors)
        .input(knowledgeSourceIdInputSchema)
        .output(textSourceInputSchema),
      updateText: oc
        .route({
          method: "PUT",
          path: "/dashboard/knowledge/texts/{id}",
          summary: "Edit a text source (it is processed again)",
          tags: ["Knowledge base"],
        })
        .errors(knowledgeErrors)
        .input(knowledgeSourceIdInputSchema.extend(textSourceInputSchema.shape))
        .output(knowledgeSourceSchema),
      remove: oc
        .route({
          method: "DELETE",
          path: "/dashboard/knowledge/{id}",
          summary: "Delete a knowledge source and its stored content",
          description: "Deleting a source that no longer exists succeeds.",
          tags: ["Knowledge base"],
        })
        .errors(dashboardErrors)
        .input(knowledgeSourceIdInputSchema)
        .output(z.object({ ok: z.literal(true) })),
    },
  },
  widget: {
    config: oc
      .route({
        method: "GET",
        path: "/widget/config",
        summary: "Public widget configuration for a widget key",
        tags: ["Widget"],
      })
      .errors({ WIDGET_NOT_FOUND: { message: "This widget doesn't exist." } })
      .input(z.object({ widgetKey: widgetKeySchema }))
      .output(publicWidgetConfigSchema),
    session: oc
      .route({
        method: "POST",
        path: "/widget/session",
        summary: "Exchange a visitor key for a visitor JWT",
        description:
          "Creates the visitor on first use. Refused when the embedding origin isn't an allowed domain (a product control, not authorization).",
        tags: ["Widget"],
      })
      .errors({
        WIDGET_NOT_FOUND: { message: "This widget doesn't exist." },
        ORIGIN_NOT_ALLOWED: {
          message: "The widget isn't enabled on this website.",
        },
      })
      .input(widgetSessionInputSchema)
      .output(widgetSessionOutputSchema),
    conversation: oc
      .route({
        method: "GET",
        path: "/widget/conversation",
        summary: "The visitor's current conversation and its messages",
        tags: ["Widget"],
      })
      .errors(visitorErrors)
      .output(widgetConversationSchema),
    sendMessage: oc
      .route({
        method: "POST",
        path: "/widget/messages",
        summary: "Send a message as the visitor",
        description:
          "Starts a conversation on the first message or after Closed, and then returns a reissued token carrying its ID.",
        tags: ["Widget"],
      })
      .errors(visitorErrors)
      .input(z.object({ body: messageBodySchema }))
      .output(
        widgetConversationSchema.extend({
          /** Set when the token was reissued (a new conversation). */
          session: visitorTokenSchema.nullable(),
        }),
      ),
    requestHuman: oc
      .route({
        method: "POST",
        path: "/widget/request-human",
        summary: "Talk to a human (Agent → Waiting)",
        tags: ["Widget"],
      })
      .errors({
        ...visitorErrors,
        INVALID_STATE: { message: "You're already waiting for a person." },
      })
      .output(widgetConversationSchema),
  },
};

export type Contract = typeof contract;

/** HTTP statuses for the contract's custom error codes (used by both handlers). */
export const errorStatusMap = {
  EMAIL_NOT_VERIFIED: 403,
  NO_WORKSPACE: 404,
  INVALID_DOMAIN: 400,
  DOMAIN_EXISTS: 409,
  DOMAIN_LIMIT: 409,
  INVALID_AVATAR: 400,
  INVALID_FILE: 400,
  KNOWLEDGE_SOURCE_NOT_FOUND: 404,
  STORAGE_UNAVAILABLE: 503,
  GENERATION_FAILED: 503,
  CONVERSATION_NOT_FOUND: 404,
  INVALID_STATE: 409,
  AGENT_OFF: 409,
  WIDGET_NOT_FOUND: 404,
  ORIGIN_NOT_ALLOWED: 403,
  VISITOR_UNAUTHORIZED: 401,
} as const;
