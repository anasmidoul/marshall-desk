"use client";

import type {
  ConversationDetail,
  ConversationSummary,
} from "@marshal-desk/contract";
import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { ORPCError } from "@orpc/client";
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";

import {
  detailToConversation,
  mergeDetail,
  mergeSummary,
  toConversation,
  type Conversation,
} from "@/components/inbox/model";
import { orpc } from "@/lib/orpc/client";

/** The URL search param that holds the open conversation. */
export const CONVERSATION_PARAM = "conversation";

export type InboxTab = "open" | "waiting" | "closed";

/** Waiting first (it needs the owner), then newest activity first. */
export function sortConversations(conversations: Conversation[]) {
  return [...conversations].sort((a, b) => {
    const waiting =
      Number(b.state === "waiting") - Number(a.state === "waiting");
    return waiting || b.lastActivityAt.getTime() - a.lastActivityAt.getTime();
  });
}

export function inTab(conversation: Conversation, tab: InboxTab) {
  if (tab === "closed") return conversation.state === "closed";
  if (tab === "waiting") return conversation.state === "waiting";
  return conversation.state !== "closed";
}

/** Matches the visitor label, city, country or the loaded message text. */
export function matchesSearch(conversation: Conversation, query: string) {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return true;
  const { visitor } = conversation;
  if (
    [visitor.label, visitor.city, visitor.country].some((value) =>
      value?.toLocaleLowerCase().includes(q),
    )
  ) {
    return true;
  }
  const messages =
    conversation.messages ??
    (conversation.latestMessage ? [conversation.latestMessage] : []);
  return messages.some(
    (message) =>
      message.sender !== "system" &&
      message.body.toLocaleLowerCase().includes(q),
  );
}

/**
 * The selected conversation lives in the URL (`?conversation=<id>`). It is
 * written with the native History API, which Next.js folds into its router:
 * `useSearchParams` updates without a server round trip.
 */
export function useSelectedConversationId() {
  const searchParams = useSearchParams();
  const selectedId = searchParams.get(CONVERSATION_PARAM);

  const select = useCallback(
    (id: string | null, { replace = false }: { replace?: boolean } = {}) => {
      const params = new URLSearchParams(window.location.search);
      const hadSelection = params.has(CONVERSATION_PARAM);
      if (id) params.set(CONVERSATION_PARAM, id);
      else params.delete(CONVERSATION_PARAM);
      const query = params.toString();
      const url = `${window.location.pathname}${query ? `?${query}` : ""}`;
      // Opening a conversation from the bare list adds a history entry (the
      // browser's back button returns to the list on phones); switching
      // between conversations replaces it.
      if (id && !hadSelection && !replace)
        window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    [],
  );

  return [selectedId, select] as const;
}

const toConversations = (summaries: ConversationSummary[]) =>
  summaries.map((summary) => toConversation(summary));

/** What the owner sees when an action fails. */
export function actionErrorMessage(error: unknown, agentName: string): string {
  if (error instanceof ORPCError) {
    if (error.code === "INVALID_STATE") {
      return "This conversation has moved on. It now shows where it is.";
    }
    if (error.code === "AGENT_OFF") {
      return `${agentName} is off. Switch it on and add a Ready knowledge source to hand conversations back.`;
    }
    if (error.code === "CONVERSATION_NOT_FOUND") {
      return "This conversation no longer exists.";
    }
    if (error.code === "BAD_REQUEST") return error.message;
  }
  return error instanceof TypeError
    ? "You seem to be offline. Check your connection and try again."
    : "Something went wrong. Try again.";
}

/**
 * The inbox's conversations through oRPC + TanStack Query: the list
 * (prefetched by the page), the open conversation's history, and the owner's
 * actions. Each action writes the returned detail into both caches.
 */
export function useInboxConversations(agentName: string) {
  const queryClient = useQueryClient();
  const listKey = orpc.dashboard.conversations.list.queryKey();

  const { data: conversations } = useSuspenseQuery({
    // Realtime events patch it; a reconnect refetches it (DashboardRealtimeProvider).
    ...orpc.dashboard.conversations.list.queryOptions(),
    refetchOnWindowFocus: false,
    select: toConversations,
  });

  const [error, setError] = useState<{ id: string; message: string } | null>(
    null,
  );

  const store = useCallback(
    (detail: ConversationDetail) => {
      queryClient.setQueryData(
        orpc.dashboard.conversations.get.queryKey({
          input: { id: detail.id },
        }),
        (current) => mergeDetail(current, detail),
      );
      queryClient.setQueryData(listKey, (list) =>
        list?.map((summary) =>
          summary.id === detail.id ? mergeSummary(summary, detail) : summary,
        ),
      );
    },
    [queryClient, listKey],
  );

  const onError = useCallback(
    (failure: unknown, { id }: { id: string }) => {
      setError({ id, message: actionErrorMessage(failure, agentName) });
      // Refused because the agent is off: the inbox's on/off was stale.
      if (failure instanceof ORPCError && failure.code === "AGENT_OFF") {
        void queryClient.invalidateQueries({
          queryKey: orpc.dashboard.settings.get.queryKey(),
        });
      }
      // Whatever moved it on, show where it is now.
      void queryClient.invalidateQueries({ queryKey: listKey });
      void queryClient.invalidateQueries({
        queryKey: orpc.dashboard.conversations.get.queryKey({ input: { id } }),
      });
    },
    [queryClient, listKey, agentName],
  );

  // Conversations with an action in flight: an action in one doesn't
  // disable the others.
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const mutationCallbacks = {
    onMutate: ({ id }: { id: string }) => {
      setError(null);
      setPendingIds((ids) => new Set(ids).add(id));
    },
    onSuccess: store,
    onError,
    onSettled: (_data: unknown, _error: unknown, { id }: { id: string }) => {
      setPendingIds((ids) => {
        const next = new Set(ids);
        next.delete(id);
        return next;
      });
    },
  };
  const reply = useMutation(
    orpc.dashboard.conversations.reply.mutationOptions(mutationCallbacks),
  );
  const takeOver = useMutation(
    orpc.dashboard.conversations.takeOver.mutationOptions(mutationCallbacks),
  );
  const close = useMutation(
    orpc.dashboard.conversations.close.mutationOptions(mutationCallbacks),
  );
  const handBack = useMutation(
    orpc.dashboard.conversations.handBack.mutationOptions(mutationCallbacks),
  );
  const markReadMutation = useMutation(
    orpc.dashboard.conversations.markRead.mutationOptions(),
  );

  /** Marks it read (only when it has unread messages), updating the list at once. */
  const markRead = useCallback(
    (id: string) => {
      const list = queryClient.getQueryData(listKey);
      if (!list?.some((summary) => summary.id === id && summary.unread)) return;
      queryClient.setQueryData(listKey, (current) =>
        current?.map((summary) =>
          summary.id === id ? { ...summary, unread: false } : summary,
        ),
      );
      markReadMutation.mutate({ id });
    },
    [queryClient, listKey, markReadMutation],
  );

  const actions = {
    markRead,
    takeOver: (id: string) => takeOver.mutate({ id }),
    close: (id: string) => close.mutate({ id }),
    handBack: (id: string) => handBack.mutate({ id }),
    /** Resolves once saved; rejects (keeping the draft) when it fails. */
    sendReply: async (id: string, body: string) => {
      await reply.mutateAsync({ id, body });
    },
    /** Whether an action on this conversation is in flight. */
    isPending: (id: string) => pendingIds.has(id),
    error,
  };

  return { conversations, actions };
}

/** The open conversation's full history; null while it loads (or with none open). */
export function useConversationHistory(id: string | null) {
  const { data = null } = useQuery({
    ...orpc.dashboard.conversations.get.queryOptions({
      input: id ? { id } : skipToken,
    }),
    refetchOnWindowFocus: false,
    select: detailToConversation,
  });
  return data?.id === id ? data : null;
}

export type InboxActions = ReturnType<typeof useInboxConversations>["actions"];
