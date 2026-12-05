// Allowed-domain policy for the embedded widget (PRD "Widget": loads only on
// the workspace's allowed domains, localhost always allowed). A product
// control, not authorization: anyone can still call the public procedures
// directly. Two places enforce it with the same rules from this module:
//
// 1. The embed page's `Content-Security-Policy: frame-ancestors` header
//    (set in proxy.ts), so browsers refuse to render the iframe elsewhere.
// 2. `widget.session`, which refuses to issue a visitor token when the
//    loader-reported host origin or the embed page's Referer origin is not
//    allowed.
//
// Real domains must be served over https on the default port; localhost may
// use http or https on any port.

const LOCALHOST = "localhost";

/** Whether `origin` (scheme://host[:port]) may embed a widget with these allowed hostnames. */
export function isAllowedEmbedOrigin(
  origin: string,
  allowedHostnames: readonly string[],
): boolean {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.origin !== origin.replace(/\/$/, "")) return false;
  if (url.hostname === LOCALHOST) {
    return url.protocol === "http:" || url.protocol === "https:";
  }
  // The default port only, as `https://<host>` in frame-ancestors allows.
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    allowedHostnames.includes(url.hostname)
  );
}

/**
 * The CSP `frame-ancestors` source list. Hostnames come from the database
 * already normalized (server/domains.ts refuses anything but a plain
 * hostname); they are checked again here because they end up in a header.
 */
export function frameAncestors(allowedHostnames: readonly string[]): string {
  const safe = allowedHostnames.filter((host) =>
    /^[a-z0-9.-]{1,253}$/.test(host),
  );
  return [
    "frame-ancestors",
    "'self'",
    "http://localhost:*",
    "https://localhost:*",
    ...safe.map((host) => `https://${host}`),
  ].join(" ");
}
