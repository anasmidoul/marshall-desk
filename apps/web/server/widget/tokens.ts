// Visitor JWTs (PRD "Identity and tokens", Security requirement 2): HS256
// with VISITOR_JWT_SECRET, shared with the realtime Worker. Minted only by
// `widget.session` in exchange for the visitor key, and reissued by
// `widget.sendMessage` when a conversation starts.
import { VISITOR_AUDIENCE } from "@marshal-desk/shared";
import { errors, jwtVerify, SignJWT } from "jose";
import { z } from "zod";

export const VISITOR_SCOPES = [
  "conversation:read",
  "conversation:write",
] as const;
/** 15 minutes; the widget refreshes silently through `widget.session`. */
export const VISITOR_TOKEN_TTL_SECONDS = 15 * 60;

const secretSchema = z
  .string({ message: "VISITOR_JWT_SECRET is not set." })
  .min(32, "VISITOR_JWT_SECRET must be at least 32 characters.");

let cachedSecret: { raw: string; key: Uint8Array } | undefined;

/**
 * Read and validated on first use, not at module load, so `next build` works
 * without it. A missing or short secret fails the call (a 500), never the
 * token check.
 */
function signingKey(): Uint8Array {
  const raw = process.env["VISITOR_JWT_SECRET"];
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

export type VisitorClaims = {
  /** Visitor ID (`sub`). */
  visitorId: string;
  /** Workspace ID (`wid`). */
  workspaceId: string;
  /** Conversation ID (`cid`), or null before the first message. */
  conversationId: string | null;
};

export type VisitorToken = { token: string; expiresAt: string };

export async function mintVisitorToken(
  claims: VisitorClaims,
  now: Date = new Date(),
): Promise<VisitorToken> {
  const iat = Math.floor(now.getTime() / 1000);
  const exp = iat + VISITOR_TOKEN_TTL_SECONDS;
  const token = await new SignJWT({
    wid: claims.workspaceId,
    cid: claims.conversationId ?? "",
    scope: [...VISITOR_SCOPES],
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.visitorId)
    .setAudience(VISITOR_AUDIENCE)
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(signingKey());
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

const payloadSchema = z.object({
  sub: z.uuid(),
  wid: z.uuid(),
  cid: z.union([z.literal(""), z.uuid()]),
  scope: z
    .array(z.string())
    .refine((scopes) => VISITOR_SCOPES.every((s) => scopes.includes(s))),
});

/**
 * The verified claims, or null for any token that isn't a current visitor
 * JWT signed with our secret: bad signature, another algorithm (including
 * `none`), another audience, expired, or missing claims.
 */
export async function verifyVisitorToken(
  token: string,
): Promise<VisitorClaims | null> {
  const key = signingKey();
  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
      audience: VISITOR_AUDIENCE,
      requiredClaims: ["sub", "exp", "iat"],
    });
    const parsed = payloadSchema.safeParse(payload);
    if (!parsed.success) return null;
    return {
      visitorId: parsed.data.sub,
      workspaceId: parsed.data.wid,
      conversationId: parsed.data.cid || null,
    };
  } catch (error) {
    if (error instanceof errors.JOSEError) return null;
    throw error;
  }
}
