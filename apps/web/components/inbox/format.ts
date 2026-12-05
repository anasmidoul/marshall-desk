import type { ConversationState } from "@/components/inbox/model";

const relativeFormat = new Intl.RelativeTimeFormat("en", {
  numeric: "auto",
  style: "narrow",
});
const timeFormat = new Intl.DateTimeFormat("en", {
  hour: "numeric",
  minute: "2-digit",
});
const dateTimeFormat = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** "Just now", "5m ago", "2h ago", "yesterday", "3d ago". */
export function formatRelative(date: Date, now: Date) {
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return "Just now";
  if (abs < 3600)
    return relativeFormat.format(Math.round(seconds / 60), "minute");
  if (abs < 86_400)
    return relativeFormat.format(Math.round(seconds / 3600), "hour");
  return relativeFormat.format(Math.round(seconds / 86_400), "day");
}

export function formatTime(date: Date) {
  return timeFormat.format(date);
}

export function formatDateTime(date: Date) {
  return dateTimeFormat.format(date);
}

/** Current time in a visitor's timezone, e.g. "3:42 PM"; null for an unknown zone. */
export function formatLocalTime(now: Date, timeZone: string) {
  try {
    return new Intl.DateTimeFormat("en", {
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    }).format(now);
  } catch {
    // The widget reports the zone; a browser can send one Intl doesn't know.
    return null;
  }
}

/** Short UTC offset of a timezone, e.g. "GMT+1". */
export function formatTimezoneOffset(now: Date, timeZone: string) {
  try {
    return (
      new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "shortOffset" })
        .formatToParts(now)
        .find((part) => part.type === "timeZoneName")?.value ?? ""
    );
  } catch {
    return "";
  }
}

const languageNames = new Intl.DisplayNames("en", { type: "language" });

/** "German (Germany)" for "de-DE". */
export function formatLanguage(tag: string) {
  try {
    return languageNames.of(tag) ?? tag;
  } catch {
    return tag;
  }
}

export function formatReferrer(referrer: string | null) {
  if (!referrer) return "Direct";
  try {
    return new URL(referrer).hostname.replace(/^www\./, "");
  } catch {
    return referrer;
  }
}

export function formatPageUrl(pageUrl: string) {
  try {
    const url = new URL(pageUrl);
    return `${url.hostname.replace(/^www\./, "")}${url.pathname === "/" ? "" : url.pathname}`;
  } catch {
    return pageUrl;
  }
}

/** Message text for a one-line preview: Markdown marks removed. */
export function formatPreview(markdown: string) {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

export const STATE_LABELS: Record<ConversationState, string> = {
  agent: "Agent",
  waiting: "Waiting",
  human: "Human",
  closed: "Closed",
};
