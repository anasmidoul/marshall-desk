import { findPublicWidgetByKey, type PublicWidget } from "@marshal-desk/db";

import { frameAncestors } from "./embed-policy";

export const SELF_ONLY = "frame-ancestors 'self'";

export type EmbedPolicy = {
  /** The embed page's Content-Security-Policy. */
  contentSecurityPolicy: string;
  /**
   * No widget has this key: proxy.ts answers 404 before the page streams
   * (once it streams, `notFound()` can no longer change the 200 status).
   * False when the lookup failed: the page then shows its own error.
   */
  unknownKey: boolean;
};

/**
 * The embed page's policy (applied by proxy.ts): the widget may be framed
 * only by its workspace's allowed domains (and localhost). An unknown key,
 * or a failed lookup, allows only the app itself.
 */
export async function embedPolicy(
  widgetKey: string,
  lookup: (
    widgetKey: string,
  ) => Promise<Pick<
    PublicWidget,
    "allowedHostnames"
  > | null> = findPublicWidgetByKey,
): Promise<EmbedPolicy> {
  try {
    const widget = await lookup(widgetKey);
    return widget
      ? {
          contentSecurityPolicy: frameAncestors(widget.allowedHostnames),
          unknownKey: false,
        }
      : { contentSecurityPolicy: SELF_ONLY, unknownKey: true };
  } catch (error) {
    console.error("Embed CSP lookup failed", error);
    return { contentSecurityPolicy: SELF_ONLY, unknownKey: false };
  }
}
