// Owner room tickets (ADR 0007): short-lived HS256 JWTs with
// REALTIME_TICKET_SECRET (shared with the Worker only) that let an owner open
// a socket to their workspace's rooms. The Worker (apps/realtime/src/
// authorize.ts) checks aud, signature, exp, sub, wid against the room,
// role "owner", `sexp` (session expiry, at most exp + 10 min), and `cid`: a
// ticket without it opens only the workspace room, a ticket with it only
// that conversation's room.
import { REALTIME_AUDIENCE } from "@marshal-desk/shared";
import { SignJWT } from "jose";
import { z } from "zod";

/** The socket must connect within this window. */
export const TICKET_CONNECT_SECONDS = 60;
/** The Worker closes the socket (4401) this long after the ticket was minted. */
export const TICKET_SESSION_SECONDS = 5 * 60;

const secretSchema = z
  .string({ message: "REALTIME_TICKET_SECRET is not set." })
  .min(32, "REALTIME_TICKET_SECRET must be at least 32 characters.");

let cachedSecret: { raw: string; key: Uint8Array } | undefined;

/** Read and validated on first use, so `next build` works without it. */
function signingKey(): Uint8Array {
  const raw = process.env["REALTIME_TICKET_SECRET"];
  const cached = cachedSecret;
  if (cached && cached.raw === raw) return cached.key;
  const parsed = secretSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid secret.");
  }
  cachedSecret = {
    raw: parsed.data,
    key: new TextEncoder().encode(parsed.data),
  };
  return cachedSecret.key;
}

export type TicketClaims = {
  /** The owner's user ID (`sub`). */
  userId: string;
  /** From the owner's membership (`wid`), never from input. */
  workspaceId: string;
  /**
   * The conversation (`cid`) for a conversation room's ticket, checked
   * against the workspace by the caller; absent for the workspace room.
   */
  conversationId?: string;
};

export async function mintRoomTicket(
  claims: TicketClaims,
  now: Date = new Date(),
): Promise<{ token: string; expiresAt: string }> {
  const iat = Math.floor(now.getTime() / 1000);
  const exp = iat + TICKET_CONNECT_SECONDS;
  const token = await new SignJWT({
    wid: claims.workspaceId,
    ...(claims.conversationId ? { cid: claims.conversationId } : {}),
    role: "owner",
    sexp: iat + TICKET_SESSION_SECONDS,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.userId)
    .setAudience(REALTIME_AUDIENCE)
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(signingKey());
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}
