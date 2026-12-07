"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { RotateCwIcon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Button } from "@/components/ui/button";
import { WidgetComposer } from "@/components/widget/widget-composer";
import { WidgetLauncher } from "@/components/widget/widget-launcher";
import {
  CLOSED_NOTICE,
  WidgetConversationMessage,
  WidgetNotice,
  WidgetTypingIndicator,
} from "@/components/widget/widget-messages";
import {
  WidgetAgentMessage,
  WidgetFrame,
  WidgetKnowledgeNote,
  WidgetPlainText,
  WidgetSuggestedQuestions,
  WidgetTalkToHuman,
  WidgetVisitorMessage,
  type WidgetIdentity,
} from "@/components/widget/widget-panel";
import { widgetOrpc } from "@/lib/orpc/widget-client";
import {
  unsavedReplies,
  type StreamingReply,
} from "@/lib/realtime/streaming-replies";
import { cn } from "@/lib/utils";

import { playChime, unlockChime } from "./chime";
import {
  listenToHost,
  postToHost,
  readHostDetails,
  type HostDetails,
} from "./host";
import {
  mergeConversation,
  useLiveConversation,
  type ConversationData,
} from "./use-live-conversation";
import { VisitorSession, type VisitorSessionState } from "./visitor-session";

/** Within this many pixels of the bottom, a growing reply keeps the view pinned there. */
const PINNED_PX = 48;

/** A streaming reply as the message it will become. */
function streamingMessage(
  reply: StreamingReply,
  conversationId: string,
): ConversationData["messages"][number] {
  return {
    id: reply.messageId,
    conversationId,
    sender: "agent",
    body: reply.text,
    createdAt: new Date(reply.startedAt).toISOString(),
    authorName: null,
    event: null,
    chunkCount: 0,
  };
}

/** Matches the panel's exit transition (duration-200). */
const CLOSE_MS = 200;

// The hash is read once; it doesn't change while the iframe lives.
let hostDetails: HostDetails | undefined;
const getHostDetails = () => (hostDetails ??= readHostDetails());
const subscribeNever = () => () => {};

const sessions = new Map<string, VisitorSession>();
const CONNECTING: VisitorSessionState = { status: "connecting" };
const noSession = {
  subscribe: subscribeNever,
  getSnapshot: () => CONNECTING,
};

/** One session per widget key for the iframe's lifetime (survives Strict Mode remounts). */
function useVisitorSession(
  widgetKey: string,
  referrerOrigin: string | undefined,
  host: HostDetails | null,
) {
  const session = useMemo(() => {
    if (!host) return null;
    let existing = sessions.get(widgetKey);
    if (!existing) {
      existing = new VisitorSession({ widgetKey, referrerOrigin, host });
      sessions.set(widgetKey, existing);
    }
    return existing;
  }, [widgetKey, referrerOrigin, host]);

  const store = session ?? noSession;
  const state = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    () => CONNECTING,
  );

  useEffect(() => {
    if (session && session.getSnapshot().status === "connecting") {
      void session.connect().catch(() => {});
    }
  }, [session]);

  return { session, state };
}

type EmbedWidgetProps = {
  widgetKey: string;
  /** Origin of the embed page's Referer, captured on the server. */
  referrerOrigin?: string;
};

/** The widget inside the embed iframe: launcher, panel and a real conversation. */
export function EmbedWidget({ widgetKey, referrerOrigin }: EmbedWidgetProps) {
  const panelId = useId();
  const queryClient = useQueryClient();
  const { data: config } = useSuspenseQuery(
    widgetOrpc.widget.config.queryOptions({ input: { widgetKey } }),
  );

  const host = useSyncExternalStore(subscribeNever, getHostDetails, () => null);
  const { session, state } = useVisitorSession(widgetKey, referrerOrigin, host);

  const [open, setOpen] = useState(false);
  const [panelMounted, setPanelMounted] = useState(false);
  const [phone, setPhone] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLDivElement>(null);

  // Replies that arrive while the host tab is unfocused chime and count as
  // unread ("(N) title" on the host page, kept by the loader). The loader
  // reports the host's focus; opening the panel or refocusing the host
  // resets the count (the loader clears its title on refocus too, so both
  // sides agree).
  const [unread, setUnread] = useState(0);
  const hostFocused = useRef(true);

  // Tell the loader where to sit, and follow its viewport and focus reports.
  useEffect(() => {
    if (!host) return;
    const stop = listenToHost(host, (message) => {
      switch (message.type) {
        case "viewport":
          setPhone(message.phone);
          break;
        case "hostFocus":
          hostFocused.current = message.focused;
          if (message.focused) setUnread(0);
          break;
      }
    });
    postToHost(host, { type: "ready", position: config.position });
    // Focus inside the iframe hides the host's focus changes from the
    // loader (switching to another app blurs only this window): report ours
    // so the loader re-reads the host's focus.
    const focusChanged = () => postToHost(host, { type: "focusChanged" });
    window.addEventListener("focus", focusChanged);
    window.addEventListener("blur", focusChanged);
    return () => {
      stop();
      window.removeEventListener("focus", focusChanged);
      window.removeEventListener("blur", focusChanged);
    };
  }, [host, config.position]);

  // Opened on its own (no loader): the iframe's document is the host.
  useEffect(() => {
    if (!host || (host.hostOrigin && window.parent !== window)) return;
    const sync = () => {
      hostFocused.current =
        document.visibilityState === "visible" && document.hasFocus();
      if (hostFocused.current) setUnread(0);
    };
    sync();
    window.addEventListener("focus", sync);
    window.addEventListener("blur", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      window.removeEventListener("blur", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [host]);

  useEffect(() => {
    if (host) postToHost(host, { type: "unread", count: unread });
  }, [host, unread]);

  // Browsers allow sound only after an interaction inside the iframe.
  useEffect(() => {
    const unlock = () => unlockChime();
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    return () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    };
  }, []);

  const live = useLiveConversation({
    session,
    state,
    onReply: () => {
      if (hostFocused.current) return;
      setUnread((count) => count + 1);
      playChime();
    },
  });

  const refused = state.status === "refused";
  useEffect(() => {
    if (refused && host) postToHost(host, { type: "layout", layout: "hidden" });
  }, [refused, host]);

  const openPanel = useCallback(() => {
    clearTimeout(closeTimer.current);
    if (host) postToHost(host, { type: "layout", layout: "open" });
    setPanelMounted(true);
    setOpen(true);
    setUnread(0);
  }, [host]);

  const closePanel = useCallback(() => {
    setOpen(false);
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(
      () => {
        setPanelMounted(false);
        if (host) postToHost(host, { type: "layout", layout: "closed" });
        launcherRef.current?.querySelector("button")?.focus();
      },
      reduced ? 0 : CLOSE_MS,
    );
  }, [host]);

  useEffect(() => {
    if (!open) return;
    // Phones would pop the keyboard over the conversation; desktops type at once.
    if (!phone) textareaRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePanel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, phone, closePanel]);

  // The conversation, once there is one. Realtime events patch this key.
  const conversationId = state.status === "ready" ? state.conversationId : null;
  const conversationKey = widgetOrpc.widget.conversation.queryKey();
  const conversation = useQuery({
    ...widgetOrpc.widget.conversation.queryOptions(),
    enabled: conversationId !== null,
  });

  const sendMessage = useMutation(
    widgetOrpc.widget.sendMessage.mutationOptions({
      onSuccess: ({ session: token, ...data }) => {
        queryClient.setQueryData<ConversationData>(conversationKey, (current) =>
          mergeConversation(current, data),
        );
        if (token && data.conversation) {
          session?.setConversation(data.conversation.id, token);
        }
      },
    }),
  );
  const requestHuman = useMutation(
    widgetOrpc.widget.requestHuman.mutationOptions({
      onSuccess: (data) =>
        queryClient.setQueryData<ConversationData>(conversationKey, (current) =>
          mergeConversation(current, data),
        ),
    }),
  );

  // One message in flight at a time: the composer and the suggested
  // questions both wait for the current send.
  const canSend = state.status === "ready" && !sendMessage.isPending;
  const send = (body: string) => sendMessage.mutateAsync({ body });

  if (refused) return null;

  const identity: WidgetIdentity = {
    agentName: config.agentName,
    workspaceName: config.workspaceName,
    agentOn: config.agentOn,
    avatarUrl: config.avatarUrl,
    avatarSeed: widgetKey,
  };
  const left = config.position === "bottom-left";
  const fullScreen = phone && panelMounted;

  return (
    <div
      data-widget-color={config.color}
      className={cn(
        "fixed inset-0 flex flex-col justify-end",
        !fullScreen && "gap-3 p-5",
        left ? "items-start" : "items-end",
      )}
    >
      {panelMounted && (
        <div
          id={panelId}
          data-state={open ? "open" : "closed"}
          inert={!open}
          className={cn(
            "flex min-h-0 w-full flex-1 flex-col transition-[opacity,translate,scale] duration-200 ease-out-expo starting:translate-y-2 starting:scale-95 starting:opacity-0 motion-reduce:transition-none",
            !fullScreen && "max-w-90",
            left ? "origin-bottom-left" : "origin-bottom-right",
            open ? "opacity-100" : "translate-y-2 scale-95 opacity-0",
          )}
        >
          <WidgetFrame
            {...identity}
            onClose={closePanel}
            className={cn(
              "flex-1",
              fullScreen && "rounded-none shadow-none ring-0",
            )}
          >
            <EmbedConversation
              identity={identity}
              greeting={config.greeting}
              suggestedQuestions={config.suggestedQuestions}
              canSend={canSend}
              data={conversation.data}
              pendingBody={
                sendMessage.isPending ? sendMessage.variables.body : null
              }
              sendFailed={sendMessage.isError}
              ownerTyping={live.ownerTyping}
              streamingReplies={live.streamingReplies}
              onSend={send}
            />
            <div className="flex shrink-0 flex-col gap-2 border-t p-3">
              {live.status === "reconnecting" && (
                <p
                  role="status"
                  className="text-center text-xs text-muted-foreground"
                >
                  Reconnecting…
                </p>
              )}
              {config.agentOn && (
                <WidgetTalkToHuman
                  disabled={
                    conversation.data?.conversation?.state !== "agent" ||
                    requestHuman.isPending
                  }
                  onClick={() => requestHuman.mutate()}
                />
              )}
              {state.status === "error" ? (
                <div className="flex items-center justify-center gap-2 py-1 text-xs text-muted-foreground">
                  Couldn&apos;t connect.
                  <Button
                    variant="widget-quiet"
                    size="sm"
                    onClick={() => void session?.connect().catch(() => {})}
                  >
                    <RotateCwIcon data-icon="inline-start" />
                    Try again
                  </Button>
                </div>
              ) : (
                <WidgetComposer
                  textareaRef={textareaRef}
                  disabled={!canSend}
                  placeholder={
                    conversation.data?.conversation?.state === "closed"
                      ? "Write to start a new conversation…"
                      : undefined
                  }
                  onSend={send}
                  // A Closed conversation's room has nobody to tell.
                  onTyping={
                    conversation.data?.conversation?.state === "closed"
                      ? undefined
                      : live.startTyping
                  }
                  onStopTyping={live.stopTyping}
                />
              )}
            </div>
          </WidgetFrame>
        </div>
      )}
      {!(fullScreen && open) && (
        <div ref={launcherRef} className="flex shrink-0">
          <WidgetLauncher
            open={open}
            panelId={panelId}
            onToggle={open ? closePanel : openPanel}
          />
        </div>
      )}
    </div>
  );
}

function EmbedConversation({
  identity,
  greeting,
  suggestedQuestions,
  canSend,
  data,
  pendingBody,
  sendFailed,
  ownerTyping,
  streamingReplies,
  onSend,
}: {
  identity: WidgetIdentity;
  greeting: string;
  suggestedQuestions: string[];
  canSend: boolean;
  data: ConversationData | undefined;
  pendingBody: string | null;
  sendFailed: boolean;
  /** The owner is typing in this conversation. */
  ownerTyping: boolean;
  /** The agent's replies being written (realtime). */
  streamingReplies: StreamingReply[];
  onSend: (body: string) => Promise<unknown>;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const messages = data?.conversation ? data.messages : [];
  const started = messages.length > 0;
  const closed = data?.conversation?.state === "closed";
  const closedNoticeShown = messages.some(
    (message) => message.sender === "system" && message.event === "closed",
  );

  // "Tess is typing…": the latest owner's first name in this conversation.
  const typingName = ownerTyping
    ? (messages.findLast(
        (message) => message.sender === "owner" && message.authorName,
      )?.authorName ?? "Someone")
    : null;

  // Bubbles of replies being written; the saved message replaces each one
  // (same key, same place), so it never shows twice. Only while the agent
  // has the conversation.
  const replies =
    data?.conversation?.state === "agent"
      ? unsavedReplies(streamingReplies, messages)
      : [];
  const streamedText = replies.map((reply) => reply.text).join("\u0000");

  // Keep the newest message in view.
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [lastId, pendingBody, sendFailed, typingName]);

  // While a reply grows, stay at the bottom unless the visitor scrolled up.
  const pinned = useRef(true);
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (element && pinned.current) element.scrollTop = element.scrollHeight;
  }, [streamedText, replies.length]);

  return (
    <div
      ref={scrollRef}
      role="log"
      aria-live="polite"
      aria-relevant="additions"
      onScroll={(event) => {
        const element = event.currentTarget;
        pinned.current =
          element.scrollHeight - element.scrollTop - element.clientHeight <
          PINNED_PX;
      }}
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4"
    >
      {identity.agentOn && <WidgetKnowledgeNote />}

      {started ? (
        [
          ...messages.map((message, index) => (
            <WidgetConversationMessage
              key={message.id}
              message={message}
              isGreeting={index === 0 && message.sender === "agent"}
              identity={identity}
            />
          )),
          ...replies.map((reply) => (
            <WidgetConversationMessage
              key={reply.messageId}
              message={streamingMessage(reply, data!.conversation!.id)}
              isGreeting={false}
              identity={identity}
              streaming
            />
          )),
        ]
      ) : (
        <WidgetAgentMessage {...identity}>
          <WidgetPlainText>{greeting}</WidgetPlainText>
        </WidgetAgentMessage>
      )}

      {closed && !closedNoticeShown && (
        <WidgetNotice>{CLOSED_NOTICE}</WidgetNotice>
      )}

      {pendingBody !== null && (
        <WidgetVisitorMessage pending>{pendingBody}</WidgetVisitorMessage>
      )}

      {typingName !== null && !closed && (
        <WidgetTypingIndicator name={typingName} />
      )}

      {sendFailed && pendingBody === null && (
        <WidgetNotice>Couldn&apos;t send your message. Try again.</WidgetNotice>
      )}

      {!started && pendingBody === null && (
        <WidgetSuggestedQuestions
          questions={identity.agentOn ? suggestedQuestions : []}
          onSelect={
            canSend
              ? (question) => void onSend(question).catch(() => {})
              : undefined
          }
        />
      )}
    </div>
  );
}
