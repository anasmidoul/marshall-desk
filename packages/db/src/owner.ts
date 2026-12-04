import { randomBytes } from "node:crypto";

import { Prisma } from "../generated/prisma/client";
import type { WorkspaceRole } from "../generated/prisma/enums";

import { getRuntimeClient } from "./client";

// Narrow, purpose-built queries that run before a workspace is known, so they
// can't use the workspace-scoped client. Each one is keyed by the signed-in
// user's ID, which callers must take from the verified session (never from
// request input). They return at most the caller's own membership or
// workspace and accept no filter, so they can't be used to read or write
// another workspace's rows.

export type Membership = { workspaceId: string; role: WorkspaceRole };

/** The signed-in owner's membership (v1: at most one), or null before onboarding. */
export async function findMembershipByUserId(
  userId: string,
): Promise<Membership | null> {
  return getRuntimeClient().workspaceMember.findUnique({
    where: { userId },
    select: { workspaceId: true, role: true },
  });
}

/** 24 URL-safe characters (144 random bits). Public: it identifies, it does not authorize. */
function generateWidgetKey(): string {
  return randomBytes(18).toString("base64url");
}

async function findOwnedWorkspace(userId: string) {
  const member = await getRuntimeClient().workspaceMember.findUnique({
    where: { userId },
    select: { workspace: { select: { id: true, name: true } } },
  });
  return member?.workspace ?? null;
}

/** Widget settings a new workspace starts with (the settings migration backfills the same). */
function defaultWidgetSettings(name: string) {
  return {
    agentName: `${name} Assistant`.slice(0, 40),
    greeting: `Hi! Ask me anything about ${name}.`,
  };
}

const MAX_ATTEMPTS = 3;

/**
 * Onboarding: creates the user's workspace and their owner membership in one
 * transaction (a nested create is atomic). Idempotent: an owner has at most
 * one workspace (unique `workspace_members.user_id`), so a repeated or
 * concurrent call returns the workspace that already exists.
 */
export async function createWorkspaceForOwner(input: {
  userId: string;
  name: string;
}): Promise<{ id: string; name: string }> {
  const existing = await findOwnedWorkspace(input.userId);
  if (existing) return existing;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await getRuntimeClient().workspace.create({
        data: {
          name: input.name,
          widgetKey: generateWidgetKey(),
          ...defaultWidgetSettings(input.name),
          members: { create: { userId: input.userId, role: "owner" } },
        },
        select: { id: true, name: true },
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2002"
      ) {
        throw error;
      }
      // Lost a race with another onboarding call for the same user: its
      // workspace is committed by now (the unique check waited for it).
      const winner = await findOwnedWorkspace(input.userId);
      if (winner) return winner;
      // Otherwise the widget key collided; retry with a new one.
    }
  }
  throw new Error("Could not create a workspace after several attempts.");
}
