import { findPublicWidgetByKey } from "@marshal-desk/db";

import { frameAncestors } from "./embed-policy";

const SELF_ONLY = "frame-ancestors 'self'";

/**
 * The embed page's Content-Security-Policy (set by proxy.ts): the widget may
 * be framed only by its workspace's allowed domains (and localhost). An
 * unknown key, or a failed lookup, allows only the app itself.
 */
export async function embedContentSecurityPolicy(
  widgetKey: string,
): Promise<string> {
  try {
    const widget = await findPublicWidgetByKey(widgetKey);
    return widget ? frameAncestors(widget.allowedHostnames) : SELF_ONLY;
  } catch (error) {
    console.error("Embed CSP lookup failed", error);
    return SELF_ONLY;
  }
}
