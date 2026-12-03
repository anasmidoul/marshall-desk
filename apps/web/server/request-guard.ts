// CSRF guard for the cookie-authenticated API routes (/api/rpc, /api/v1).

const SAFE_METHODS = new Set(["GET", "HEAD"]);

/**
 * CSRF defence for cookie-authenticated calls (session cookies are also
 * SameSite=Lax). A browser marks cross-site requests with
 * `Sec-Fetch-Site: cross-site` and sends `Origin` on every non-GET request; an
 * origin (scheme + host + port) that differs from the request's own, including
 * the opaque `null`, is another site. Requests with neither header are not
 * from a browser page and carry no ambient cookies worth forging.
 */
export function isCrossOrigin(request: Request): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = request.headers.get("origin");
  if (origin === null) return false;
  const url = new URL(request.url);
  // Behind proxies (Vercel) the first forwarded value is the client-facing one.
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host") ||
    url.host;
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    url.protocol.replace(/:$/, "");
  try {
    return new URL(origin).origin !== new URL(`${proto}://${host}`).origin;
  } catch {
    return true;
  }
}

/** `application/json` or a `+json` type, ignoring parameters such as charset. */
export function isJsonContentType(request: Request): boolean {
  const type = request.headers.get("content-type");
  if (type === null) return false;
  const essence = type.split(";")[0]!.trim().toLowerCase();
  return (
    essence === "application/json" ||
    /^application\/[\w.+-]+\+json$/.test(essence)
  );
}

/**
 * Rejects unsafe-method requests from another origin (403) and, when
 * `requireJson`, any body that isn't JSON (415): HTML forms can only send
 * urlencoded, multipart or text/plain, so this closes form-based CSRF on the
 * REST API. RPCLink (same origin) sends JSON, or multipart when an input holds
 * files, so /api/rpc checks only the origin.
 */
export function rejectUnsafeRequest(
  request: Request,
  { requireJson }: { requireJson: boolean },
): Response | null {
  if (SAFE_METHODS.has(request.method)) return null;
  if (isCrossOrigin(request)) {
    return new Response("Cross-origin request refused", { status: 403 });
  }
  if (requireJson && !isJsonContentType(request)) {
    return new Response("Send a JSON body (Content-Type: application/json)", {
      status: 415,
    });
  }
  return null;
}
