// `widget.session`: the visitor key → visitor JWT exchange (PRD "Identity
// and tokens", "Visitors"). The workspace comes from the widget key lookup;
// the visitor from the visitor key, whose SHA-256 is all Postgres keeps.
import { createHash, randomBytes } from "node:crypto";

import type { PublicWidget, WorkspaceDb } from "@marshal-desk/db";

import { isAllowedEmbedOrigin } from "../embed-policy";
import type { CapturedDetails } from "./details";
import { mintVisitorToken, type VisitorToken } from "./tokens";

/** 32 random bytes, base64url (43 characters). The visitor's long-term identity on one browser. */
export function generateVisitorKey(): string {
  return randomBytes(32).toString("base64url");
}

export function hashVisitorKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/**
 * The allowed-domain check (a product control, not authorization): every
 * origin we were told about must be allowed, and there must be at least one.
 */
export function embedOriginsAllowed(
  origins: { hostOrigin?: string; referrerOrigin?: string },
  allowedHostnames: readonly string[],
): boolean {
  const present = [origins.hostOrigin, origins.referrerOrigin].filter(
    (origin): origin is string => origin !== undefined && origin !== "",
  );
  return (
    present.length > 0 &&
    present.every((origin) => isAllowedEmbedOrigin(origin, allowedHostnames))
  );
}

export type SessionResult = VisitorToken & {
  visitorKey: string;
  visitorId: string;
  conversationId: string | null;
};

/**
 * Finds the visitor by key (or creates one with a fresh key), records this
 * visit's details, resumes the open conversation if there is one and mints
 * the visitor JWT.
 */
export async function openVisitorSession(input: {
  widget: PublicWidget;
  db: WorkspaceDb;
  visitorKey: string | undefined;
  details: CapturedDetails;
}): Promise<SessionResult> {
  const { widget, db, details } = input;
  const now = new Date();

  let visitorKey = input.visitorKey;
  let visitor: { id: string } | null = null;
  if (visitorKey) {
    // Undefined details are unknown this time; the stored values stay.
    const updated = await db.visitor.updateManyAndReturn({
      where: { keyHash: hashVisitorKey(visitorKey) },
      data: { ...details, lastSeenAt: now },
      select: { id: true },
    });
    visitor = updated[0] ?? null;
  }
  if (!visitor) {
    // First visit, or a key this workspace doesn't know: a new visitor with a
    // key we generate (a client-chosen key is never adopted).
    visitorKey = generateVisitorKey();
    visitor = await db.visitor.create({
      data: {
        workspaceId: widget.workspaceId,
        keyHash: hashVisitorKey(visitorKey),
        country: details.country ?? null,
        city: details.city ?? null,
        timezone: details.timezone ?? null,
        language: details.language ?? null,
        browser: details.browser ?? null,
        os: details.os ?? null,
        pageUrl: details.pageUrl ?? null,
        referrer: details.referrer ?? null,
        createdAt: now,
        lastSeenAt: now,
      },
      select: { id: true },
    });
  }

  const open = await db.conversation.findFirst({
    where: { visitorId: visitor.id, state: { not: "closed" } },
    select: { id: true },
  });
  const conversationId = open?.id ?? null;

  const token = await mintVisitorToken(
    { visitorId: visitor.id, workspaceId: widget.workspaceId, conversationId },
    now,
  );
  return {
    ...token,
    visitorKey: visitorKey!,
    visitorId: visitor.id,
    conversationId,
  };
}
