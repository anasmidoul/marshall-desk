"use client";

import type { ConversationSummary } from "@marshal-desk/contract";
import {
  workspaceRoomEventSchema,
  type ConversationActivityEvent,
  type KnowledgeSourceEvent,
  type WorkspaceRoomEvent,
} from "@marshal-desk/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { visitorLabel } from "@/components/inbox/model";
import {
  applyActivityToList,
  applyState,
  entersWaiting,
  isNewerMessage,
} from "@/components/realtime/inbox-cache";
import { applyKnowledgeSourceEvent } from "@/components/realtime/knowledge-cache";
import { TypingStore } from "@/components/realtime/typing-store";
import { useOwnerRoom } from "@/components/realtime/use-owner-room";
import { showBrowserNotification } from "@/lib/notifications/browser-notifications";
import { playChime, unlockAudioOnGesture } from "@/lib/notifications/chime";
import { watchTabBadge } from "@/lib/notifications/tab-badge";
import { orpc } from "@/lib/orpc/client";
import type { RoomStatus } from "@/lib/realtime/use-room";

const INBOX_PATH = "/dashboard/inbox";
/** Visitor messages read live are marked read on the server after this. */
const LIVE_READ_DEBOUNCE_MS = 1_000;

type DashboardRealtime = {
  /** The workspace room's connection. */
  status: RoomStatus;
  /** Visitor typing per conversation, from both rooms. */
  typing: TypingStore;
  /** The inbox tells which conversation is open (null when none). */
  setOpenConversation: (id: string | null) => void;
};

const DashboardRealtimeContext = createContext<DashboardRealtime | null>(null);

export function useDashboardRealtime() {
  const value = useContext(DashboardRealtimeContext);
  if (!value) {
    throw new Error("useDashboardRealtime needs <DashboardRealtimeProvider>.");
  }
  return value;
}

/** Conversation IDs with the visitor typing right now. */
export function useVisitorTyping(): ReadonlySet<string> {
  const { typing } = useDashboardRealtime();
  return useSyncExternalStore(
    typing.subscribe,
    typing.getSnapshot,
    typing.getSnapshot,
  );
}

const tabFocused = () => !document.hidden && document.hasFocus();

function preview(event: ConversationActivityEvent) {
  const { latestMessage } = event;
  if (latestMessage.sender === "system") return "Reply to take over.";
  const body = latestMessage.body.replace(/\s+/g, " ").trim();
  return body.length > 140 ? `${body.slice(0, 139)}…` : body;
}

/**
 * The dashboard's workspace room, held on every dashboard page: patches the
 * inbox cache, tracks visitor typing, and notifies the owner (browser
 * notification, tab badge, chime) when a conversation enters Waiting or a
 * visitor writes while the tab is in the background.
 */
export function DashboardRealtimeProvider({
  children,
}: {
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const [typing] = useState(() => new TypingStore());
  const openConversation = useRef<string | null>(null);
  const onInbox = useRef(false);
  useEffect(() => {
    onInbox.current = pathname === INBOX_PATH;
  }, [pathname]);

  // Tab badge: what arrived while the tab was in the background.
  const unseen = useRef(0);
  const badge = useRef<ReturnType<typeof watchTabBadge> | null>(null);
  useEffect(() => {
    const watcher = watchTabBadge(() => unseen.current);
    badge.current = watcher;
    const clear = () => {
      if (!tabFocused() || unseen.current === 0) return;
      unseen.current = 0;
      watcher.update();
    };
    window.addEventListener("focus", clear);
    document.addEventListener("visibilitychange", clear);
    const unlock = unlockAudioOnGesture();
    return () => {
      window.removeEventListener("focus", clear);
      document.removeEventListener("visibilitychange", clear);
      unlock();
      watcher.dispose();
      badge.current = null;
    };
  }, []);

  useEffect(() => () => typing.clear(), [typing]);

  // Visitor messages that arrive in the conversation the owner is reading
  // (focused inbox) never show as unread locally; tell the server too, or
  // they come back unread on the next refetch.
  const { mutate: markRead } = useMutation(
    orpc.dashboard.conversations.markRead.mutationOptions(),
  );
  const liveRead = useRef(new Map<string, number>());
  const markReadSoon = useCallback(
    (id: string) => {
      const timers = liveRead.current;
      window.clearTimeout(timers.get(id));
      timers.set(
        id,
        window.setTimeout(() => {
          timers.delete(id);
          markRead({ id });
        }, LIVE_READ_DEBOUNCE_MS),
      );
    },
    [markRead],
  );
  useEffect(() => {
    const timers = liveRead.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const notifyWaiting = useCallback(
    async (event: ConversationActivityEvent, summary?: ConversationSummary) => {
      let label = summary && visitorLabel(summary.visitor);
      if (!label) {
        // A new conversation: its visitor details come with the detail.
        label = await queryClient
          .fetchQuery(
            orpc.dashboard.conversations.get.queryOptions({
              input: { id: event.conversationId },
            }),
          )
          .then((detail) => visitorLabel(detail.visitor))
          .catch(() => "A visitor");
      }
      showBrowserNotification({
        title: `${label} is waiting`,
        body: preview(event),
        tag: `conversation-${event.conversationId}`,
        onClick: () =>
          router.push(
            `${INBOX_PATH}?conversation=${encodeURIComponent(event.conversationId)}`,
          ),
      });
    },
    [queryClient, router],
  );

  const onActivity = useCallback(
    (event: ConversationActivityEvent) => {
      const listKey = orpc.dashboard.conversations.list.queryKey();
      const list = queryClient.getQueryData(listKey);
      const summary = list?.find((c) => c.id === event.conversationId);
      const focused = tabFocused();
      const open = focused && onInbox.current ? openConversation.current : null;
      const visitorWrote =
        event.latestMessage.sender === "visitor" &&
        (summary
          ? isNewerMessage(summary.latestMessage, event.latestMessage)
          : true);

      if (event.latestMessage.sender === "visitor") {
        typing.set(event.conversationId, false);
      }
      if (visitorWrote && event.conversationId === open) {
        markReadSoon(event.conversationId);
      }
      // A cached history of a conversation that isn't open is now behind:
      // mark it stale, so switching back to it refetches. The open one is
      // patched by its own room.
      if (event.conversationId !== openConversation.current) {
        void queryClient.invalidateQueries({
          queryKey: orpc.dashboard.conversations.get.queryKey({
            input: { id: event.conversationId },
          }),
          refetchType: "none",
        });
      } else {
        // Activity carries the conversation's state after its commit. Apply
        // it to the open history when the activity is at least as new, so a
        // late `conversation.state` event (ignored there as older than the
        // list's activity) can't leave the thread in a stale state.
        queryClient.setQueryData(
          orpc.dashboard.conversations.get.queryKey({
            input: { id: event.conversationId },
          }),
          (detail) =>
            detail && applyState(detail, event.state, event.lastActivityAt),
        );
      }
      if (list) {
        const result = applyActivityToList(list, event, open);
        if (result.refetch) {
          void queryClient.invalidateQueries({ queryKey: listKey });
        } else {
          queryClient.setQueryData(listKey, result.list);
        }
      } else {
        // Not loaded here (Home): mark it stale for the next visit.
        void queryClient.invalidateQueries({ queryKey: listKey });
      }

      const waiting = entersWaiting(event, summary?.state);
      if (!waiting && !(visitorWrote && !focused)) return;

      void playChime();
      if (!focused) {
        unseen.current += 1;
        badge.current?.update();
      }
      // In a focused inbox the list already shows it; elsewhere, say so.
      if (waiting && !(focused && onInbox.current)) {
        void notifyWaiting(event, summary);
      }
    },
    [queryClient, typing, notifyWaiting, markReadSoon],
  );

  // A knowledge source finished processing (or failed): show its status,
  // and the agent's on/off, which a first Ready source (or the last one
  // failing on re-processing) can flip.
  const onKnowledgeSource = useCallback(
    (event: KnowledgeSourceEvent) => {
      const listKey = orpc.dashboard.knowledge.list.queryKey();
      const list = queryClient.getQueryData(listKey);
      const next = list && applyKnowledgeSourceEvent(list, event);
      if (next) {
        if (next !== list) queryClient.setQueryData(listKey, next);
      } else {
        // Not loaded here, or added elsewhere: refetch when next shown.
        void queryClient.invalidateQueries({ queryKey: listKey });
      }
      void queryClient.invalidateQueries({
        queryKey: orpc.dashboard.settings.get.queryKey(),
      });
    },
    [queryClient],
  );

  const onEvent = useCallback(
    (event: WorkspaceRoomEvent) => {
      switch (event.type) {
        case "conversation.activity":
          onActivity(event);
          break;
        case "knowledge.source":
          onKnowledgeSource(event);
          break;
        case "typing":
          if (event.role === "visitor") {
            typing.set(event.conversationId, event.typing);
          }
          break;
      }
    },
    [onActivity, onKnowledgeSource, typing],
  );

  const onOpen = useCallback(() => {
    // Events may have been missed (before the first open too): resync the
    // inbox from Postgres.
    typing.clear();
    void queryClient.invalidateQueries({
      queryKey: orpc.dashboard.conversations.key(),
    });
    // Knowledge sources may have finished processing meanwhile.
    void queryClient.invalidateQueries({
      queryKey: orpc.dashboard.knowledge.list.queryKey(),
    });
  }, [queryClient, typing]);

  const { status } = useOwnerRoom({
    schema: workspaceRoomEventSchema,
    onEvent,
    onOpen,
  });

  const setOpenConversation = useCallback((id: string | null) => {
    openConversation.current = id;
  }, []);

  const value = useMemo(
    () => ({ status, typing, setOpenConversation }),
    [status, typing, setOpenConversation],
  );

  return (
    <DashboardRealtimeContext value={value}>
      {children}
    </DashboardRealtimeContext>
  );
}
