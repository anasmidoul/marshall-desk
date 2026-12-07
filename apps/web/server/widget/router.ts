// widget.* (the embedded widget, public). `config` and `session` resolve the
// workspace from the widget key; every other procedure takes the workspace,
// visitor and conversation only from the verified visitor JWT
// (`requireVisitor`). Workspace IDs in input or headers are never read.
import { createWorkspaceDb, findPublicWidgetByKey } from "@marshal-desk/db";
import { isAgentOn } from "@marshal-desk/shared";

import { base } from "../base";
import { publicationsFor, publishAfterCommit } from "../realtime/events";
import {
  refreshSuggestedQuestions,
  suggestedQuestionsStale,
} from "../suggested-questions";
import {
  agentIsOn,
  type HasReadySource,
  readySourceExists,
  readConversation,
  requestHuman,
  sendVisitorMessage,
} from "./conversation";
import { captureDetails } from "./details";
import { requireVisitor } from "./middleware";
import { embedOriginsAllowed, openVisitorSession } from "./session";
import { mintVisitorToken } from "./tokens";

export type WidgetRouterOptions = {
  /** Production: whether a knowledge source is Ready. */
  hasReadySource?: HasReadySource;
};

/** Built by a factory so tests can inject `hasReadySource`; the app uses `widgetRouter`. */
export function createWidgetRouter({
  hasReadySource = readySourceExists,
}: WidgetRouterOptions = {}) {
  const config = base.widget.config.handler(
    async ({ input, context, errors }) => {
      const widget = await findPublicWidgetByKey(input.widgetKey);
      if (!widget) throw errors.WIDGET_NOT_FOUND();
      const db = createWorkspaceDb(widget.workspaceId);
      const readySource = await hasReadySource(db);
      const agentOn = isAgentOn({
        agentEnabled: widget.agentEnabled,
        hasReadySource: readySource,
      });
      let suggestedQuestions: string[] = [];
      if (agentOn) {
        const stored = await db.workspace.findUnique({
          where: { id: widget.workspaceId },
          select: { suggestedQuestions: true },
        });
        suggestedQuestions = stored?.suggestedQuestions ?? [];
        // Out of date (a source changed since): this visitor gets the stored
        // ones, the next one the regenerated ones.
        const generate = context.suggestQuestions;
        if (
          generate &&
          (await suggestedQuestionsStale(db, widget.workspaceId))
        ) {
          context.defer(async () => {
            await refreshSuggestedQuestions(db, widget.workspaceId, generate);
          });
        }
      }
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
        agentOn,
        suggestedQuestions,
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
      // Committed: publish what this call created (greeting, visitor
      // message, Waiting notice) and the inbox activity.
      const visitorMessage = result.created.find(
        (message) => message.sender === "visitor",
      );
      if (visitorMessage) {
        const { agent } = context;
        const conversationId = result.conversation.id;
        // In Agent, the agent pipeline runs after the publications, in the
        // same deferred task (so its events follow the visitor message's).
        const runAgent =
          agent && result.conversation.state === "agent"
            ? () =>
                agent({
                  db: context.db,
                  workspaceId: context.workspaceId,
                  conversationId,
                  visitorMessage,
                  publisher: context.publisher,
                  agentOn: () =>
                    agentIsOn(context.db, context.workspaceId, hasReadySource),
                })
            : undefined;
        publishAfterCommit(
          context,
          publicationsFor({
            workspaceId: context.workspaceId,
            conversationId: result.conversation.id,
            messages: result.created,
            state: result.conversation.state,
            // The first created row carries the transaction's timestamp,
            // which is also the conversation's lastActivityAt.
            lastActivityAt: result.created[0]!.createdAt,
            stateChanged: false,
            latestMessage: visitorMessage,
            // A new conversation opens with the greeting; appending to an
            // existing one creates only the visitor message.
            created: result.created[0]!.sender !== "visitor",
          }),
          runAgent,
        );
      }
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
      // Committed: the Waiting notice, the state, and the inbox activity.
      const notice = result.created[0];
      if (notice) {
        publishAfterCommit(
          context,
          publicationsFor({
            workspaceId: context.workspaceId,
            conversationId: result.conversation.id,
            messages: result.created,
            state: result.conversation.state,
            lastActivityAt: notice.createdAt,
            stateChanged: true,
            latestMessage: notice,
            created: false,
          }),
        );
      }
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
