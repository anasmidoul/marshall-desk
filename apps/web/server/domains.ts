// Allowed-domain normalization. Pure: the dashboard's domains.add uses it now,
// and the embed origin check reuses it, so both compare the same form. The
// result goes into a CSP `frame-ancestors` header later, so anything that is
// not a plain DNS hostname is refused.

/** Always allowed for local testing; never stored. */
export const LOCALHOST = "localhost";

/**
 * A DNS hostname: dot-separated labels of letters, digits and inner hyphens,
 * at least two labels, a final label that starts with a letter (so IPv4
 * addresses are refused), 253 characters at most.
 */
const HOSTNAME =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** Whitespace, quotes, separators and wildcards anywhere in the input. */
const FORBIDDEN = /[\s"'`;,*\\<>{}|^\p{Cc}]/u;

const SCHEME = /^([a-z][a-z0-9+.-]*):\/\//i;

/**
 * Reduces what an owner types ("Example.com", "https://example.com/pricing",
 * "example.com:8080") to a lowercase ASCII hostname ("example.com"), with
 * internationalized names in punycode and any trailing dot removed.
 *
 * Returns `LOCALHOST` for localhost (with or without scheme or port), and
 * null for anything else that is not a hostname: IP addresses, userinfo,
 * wildcards, non-http(s) schemes, single-label names.
 */
export function normalizeHostname(raw: string): string | null {
  const input = raw.trim();
  if (input === "" || input.length > 300 || FORBIDDEN.test(input)) return null;

  const scheme = SCHEME.exec(input)?.[1]?.toLowerCase();
  if (scheme !== undefined && scheme !== "http" && scheme !== "https") {
    return null;
  }

  let url: URL;
  try {
    url = new URL(scheme === undefined ? `https://${input}` : input);
  } catch {
    return null;
  }
  if (url.username !== "" || url.password !== "") return null;

  const hostname = url.hostname.replace(/\.$/, "");
  if (hostname === LOCALHOST) return LOCALHOST;
  return HOSTNAME.test(hostname) ? hostname : null;
}
