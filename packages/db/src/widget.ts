import type { WidgetColor, WidgetPosition } from "../generated/prisma/enums";

import { getRuntimeClient } from "./client";

// The one query the public widget runs before a workspace is known: the embed
// page, the visitor-session exchange and the embed's frame-ancestors header
// resolve a widget key (public, random, in the install snippet) to the
// workspace's public widget configuration. It is keyed only by the widget
// key, takes no filter, and returns only what any visitor of a site running
// the widget may see, plus the workspace ID the caller then hands to the
// workspace-scoped client. A widget key identifies; it does not authorize.

export type PublicWidget = {
  workspaceId: string;
  workspaceName: string;
  agentName: string;
  greeting: string;
  color: WidgetColor;
  position: WidgetPosition;
  agentEnabled: boolean;
  agentAvatarKey: string | null;
  /** Normalized hostnames; localhost is implicit and not stored. */
  allowedHostnames: string[];
};

/** Widget keys are 24 URL-safe characters (owner.ts); anything else can't match. */
const WIDGET_KEY = /^[A-Za-z0-9_-]{24}$/;

export async function findPublicWidgetByKey(
  widgetKey: string,
): Promise<PublicWidget | null> {
  if (!WIDGET_KEY.test(widgetKey)) return null;
  const row = await getRuntimeClient().workspace.findUnique({
    where: { widgetKey },
    select: {
      id: true,
      name: true,
      agentName: true,
      greeting: true,
      widgetColor: true,
      widgetPosition: true,
      agentEnabled: true,
      agentAvatarKey: true,
      allowedDomains: {
        select: { hostname: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!row) return null;
  return {
    workspaceId: row.id,
    workspaceName: row.name,
    agentName: row.agentName,
    greeting: row.greeting,
    color: row.widgetColor,
    position: row.widgetPosition,
    agentEnabled: row.agentEnabled,
    agentAvatarKey: row.agentAvatarKey,
    allowedHostnames: row.allowedDomains.map((domain) => domain.hostname),
  };
}
