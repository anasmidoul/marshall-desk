// Visitor details (GLOSSARY): anonymous facts shown to the owner beside the
// conversation. Country and city come from Vercel's geolocation of the
// request, browser and OS from the User-Agent parsed here; the widget reports
// timezone, language, page and referrer. The raw IP and the raw User-Agent
// are never stored.
import { geolocation } from "@vercel/functions";
import UAParser from "ua-parser-js";

export type VisitorDetailsInput = {
  timezone?: string;
  language?: string;
  pageUrl?: string;
  referrer?: string;
};

/** Undefined fields are unknown this time (an update keeps the stored value). */
export type CapturedDetails = {
  country?: string;
  city?: string;
  timezone?: string;
  language?: string;
  browser?: string;
  os?: string;
  pageUrl?: string;
  referrer?: string;
};

const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** Trimmed, control characters removed, at most `max` characters; undefined when empty. */
function clean(value: string | undefined, max: number): string | undefined {
  if (value === undefined) return undefined;
  const text = value.replace(CONTROL, "").trim().slice(0, max).trim();
  return text || undefined;
}

/** Only absolute http(s) URLs are kept. */
function httpUrl(value: string | undefined): string | undefined {
  const text = clean(value, 2000);
  if (!text) return undefined;
  try {
    const url = new URL(text);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return url.href.length <= 2000 ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function decodeCity(city: string | undefined): string | undefined {
  if (!city) return undefined;
  try {
    return decodeURIComponent(city);
  } catch {
    return city;
  }
}

function location(request: Request): { country?: string; city?: string } {
  try {
    const geo = geolocation(request);
    return { country: geo.country, city: geo.city };
  } catch {
    // A malformed percent-encoded city header: fall back to the raw headers.
    return {
      country: request.headers.get("x-vercel-ip-country") ?? undefined,
      city: decodeCity(request.headers.get("x-vercel-ip-city") ?? undefined),
    };
  }
}

const OS_NAMES: Record<string, string> = { "Mac OS": "macOS" };

/** "Chrome 131" and "macOS" / "Windows 10" / "iOS 18", from the User-Agent. */
export function parseUserAgent(userAgent: string | null | undefined): {
  browser?: string;
  os?: string;
} {
  if (!userAgent) return {};
  const parser = new UAParser(userAgent.slice(0, 1000));
  const browser = parser.getBrowser();
  const os = parser.getOS();

  const browserLabel = browser.name
    ? [browser.name, browser.major].filter(Boolean).join(" ")
    : undefined;

  let osLabel: string | undefined;
  if (os.name) {
    const name = OS_NAMES[os.name] ?? os.name;
    // Browsers freeze the macOS version in the User-Agent at 10.15, so the
    // version there says nothing about the real one.
    const major =
      name === "macOS" && os.version?.startsWith("10.15")
        ? undefined
        : os.version?.split(".")[0];
    osLabel = [name, major].filter(Boolean).join(" ");
  }

  return {
    browser: clean(browserLabel, 100),
    os: clean(osLabel, 100),
  };
}

export function captureDetails(
  request: Request | undefined,
  input: VisitorDetailsInput,
): CapturedDetails {
  const geo = request ? location(request) : {};
  const device = parseUserAgent(request?.headers.get("user-agent"));
  return {
    country: clean(geo.country, 100),
    city: clean(geo.city, 100),
    timezone: clean(input.timezone, 100),
    language: clean(input.language, 100),
    browser: device.browser,
    os: device.os,
    pageUrl: httpUrl(input.pageUrl),
    referrer: httpUrl(input.referrer),
  };
}
