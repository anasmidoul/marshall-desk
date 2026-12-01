// oRPC contract (Zod input/output schemas + OpenAPI routes), implemented in
// apps/web/server. Procedures are added per milestone (see PRD.md).
import "@orpc/openapi/extensions/route";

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
        .errors({
          ...ownerErrors,
          NO_WORKSPACE: { message: "Create a workspace to continue." },
        })
        .output(workspaceSchema),
    },
  },
};

export type Contract = typeof contract;

/** HTTP statuses for the contract's custom error codes (used by both handlers). */
export const errorStatusMap = {
  EMAIL_NOT_VERIFIED: 403,
  NO_WORKSPACE: 404,
} as const;
