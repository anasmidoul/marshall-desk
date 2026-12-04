// widget.* (the embedded widget, public). `config` and `session` resolve the
// workspace from the widget key; every other procedure takes the workspace,
// visitor and conversation only from the verified visitor JWT
// (`requireVisitor`). Workspace IDs in input or headers are never read.
import { createWorkspaceDb, findPublicWidgetByKey } from "@marshal-desk/db";
import { isAgentOn } from "@marshal-desk/shared";

import { base } from "../base";
import {
  type HasReadySource,
  noReadySource,
  readConversation,
  requestHuman,
  sendVisitorMessage,
} from "./conversation";
import { captureDetails } from "./details";
import { requireVisitor } from "./middleware";
import { embedOriginsAllowed, openVisitorSession } from "./session";
import { mintVisitorToken } from "./tokens";

export type WidgetRouterOptions = {
  /** Production: no knowledge sources yet (milestone 3), so always false. */
  hasReadySource?: HasReadySource;
};

/** Built by a factory so tests can inject `hasReadySource`; the app uses `widgetRouter`. */
export function createWidgetRouter({
  hasReadySource = noReadySource,
}: WidgetRouterOptions = {}) {
  const config = base.widget.config.handler(
    async ({ input, context, errors }) => {
      const widget = await findPublicWidgetByKey(input.widgetKey);
      if (!widget) throw errors.WIDGET_NOT_FOUND();
      const db = createWorkspaceDb(widget.workspaceId);
      const readySource = await hasReadySource(db);
      return {
        workspaceName: widget.workspaceName,
        agentName: widget.agentName,
        greeting: widget.greeting,
        color: widget.color,
        position:
          widget.position === "bottom_left" ? "bottom-left" : "bottom-right",
        avatarUrl: widget.agentAvatarKey
          ? context.storage.publicUrl(widget.agentAvatarKey)
          : null,
        agentOn: isAgentOn({
          agentEnabled: widget.agentEnabled,
          hasReadySource: readySource,
        }),
        suggestedQuestions: [],
      };
    },
  );

  const session = base.widget.session.handler(
    async ({ input, context, errors }) => {
      const widget = await findPublicWidgetByKey(input.widgetKey);
      if (!widget) throw errors.WIDGET_NOT_FOUND();
      if (!embedOriginsAllowed(input, widget.allowedHostnames)) {
        throw errors.ORIGIN_NOT_ALLOWED();
      }
      return openVisitorSession({
        widget,
        db: createWorkspaceDb(widget.workspaceId),
        visitorKey: input.visitorKey,
        details: captureDetails(context.request, input.details),
      });
    },
  );

  const conversation = base.widget.conversation
    .use(requireVisitor)
    .handler(async ({ context }) => readConversation(context));

  const sendMessage = base.widget.sendMessage
    .use(requireVisitor)
    .handler(async ({ input, context }) => {
      const result = await sendVisitorMessage(
        context,
        input.body,
        hasReadySource,
      );
      // Realtime publishing of `result.created` goes here (after commit).
      const reissued = result.conversationChanged
        ? await mintVisitorToken({
            visitorId: context.visitorId,
            workspaceId: context.workspaceId,
            conversationId: result.conversation.id,
          })
        : null;
      return {
        conversation: result.conversation,
        messages: result.messages,
        session: reissued,
      };
    });

  const requestHumanProcedure = base.widget.requestHuman
    .use(requireVisitor)
    .handler(async ({ context, errors }) => {
      const result = await requestHuman(context, hasReadySource);
      if ("invalid" in result) throw errors.INVALID_STATE();
      // Realtime publishing of `result.created` goes here (after commit).
      return { conversation: result.conversation, messages: result.messages };
    });

  return base.widget.router({
    config,
    session,
    conversation,
    sendMessage,
    requestHuman: requestHumanProcedure,
  });
}

export const widgetRouter = createWidgetRouter();
