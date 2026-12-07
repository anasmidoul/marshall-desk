"use client";

import {
  InboxIcon,
  MessagesSquareIcon,
  PanelRightIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { useDefaultLayout, usePanelRef } from "react-resizable-panels";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { ConversationList } from "@/components/inbox/conversation-list";
import { ConversationView } from "@/components/inbox/conversation-view";
import { useInboxLayout, useNow } from "@/components/inbox/hooks";
import { InboxSkeleton } from "@/components/inbox/inbox-skeleton";
import { AgentProvider, useAgent } from "@/components/inbox/agent-context";
import type {
  AgentProfile,
  Conversation,
  OwnerProfile,
} from "@/components/inbox/model";
import {
  inTab,
  matchesSearch,
  sortConversations,
  useConversationHistory,
  useInboxConversations,
  useSelectedConversationId,
  type InboxActions,
  type InboxTab,
} from "@/components/inbox/use-inbox";
import {
  useConversationRoom,
  type OwnerTyping,
} from "@/components/inbox/use-conversation-room";
import { VisitorDetails } from "@/components/inbox/visitor-details";
import {
  useDashboardRealtime,
  useVisitorTyping,
} from "@/components/realtime/dashboard-realtime";
import { orpc } from "@/lib/orpc/client";
import { cn } from "@/lib/utils";
import { TooltipButton } from "@/components/dashboard/tooltip-button";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Eyebrow } from "@/components/ui/eyebrow";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const TABS: { value: InboxTab; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "waiting", label: "Waiting" },
  { value: "closed", label: "Closed" },
];

function emptyTabCopy(
  agentName: string,
): Record<InboxTab, { title: string; description: string }> {
  return {
    open: {
      title: "No open conversations",
      description:
        "When visitors write to you through your widget, their conversations show up here.",
    },
    waiting: {
      title: "Nobody is waiting",
      description: `Conversations that need you show up here: new ones while ${agentName} is off, and ones ${agentName} hands to you.`,
    },
    closed: {
      title: "No closed conversations",
      description:
        "Conversations you close, or that go 24 hours without messages, show up here.",
    },
  };
}

/** Everything the panes need, computed once per render of the inbox. */
type InboxModel = {
  now: Date;
  tab: InboxTab;
  setTab: (tab: InboxTab) => void;
  query: string;
  setQuery: (query: string) => void;
  lists: Record<InboxTab, Conversation[]>;
  waitingCount: number;
  selected: Conversation | null;
  open: (id: string) => void;
  close: () => void;
  actions: InboxActions;
  ownerTyping: OwnerTyping;
};

function ListPane({
  model,
  selectOnFocus,
}: {
  model: InboxModel;
  selectOnFocus: boolean;
}) {
  const { tab, setTab, query, setQuery, lists, waitingCount, selected, now } =
    model;
  const emptyCopy = emptyTabCopy(useAgent().name);
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => setTab(value as InboxTab)}
      className="h-full min-h-0 gap-0"
    >
      <header className="flex h-16 shrink-0 flex-col justify-center border-b px-4">
        <Eyebrow>
          {waitingCount > 0
            ? `${waitingCount} waiting for you`
            : "Nobody waiting"}
        </Eyebrow>
        <h2 className="text-base leading-6 font-semibold">Conversations</h2>
      </header>
      <div className="shrink-0 px-3 pt-3">
        <TabsList className="w-full" aria-label="Filter by conversation state">
          {TABS.map(({ value, label }) => (
            <TabsTrigger key={value} value={value}>
              {label}
              {value === "waiting" && waitingCount > 0 && (
                <span className="text-xs text-primary-text tabular-nums">
                  {waitingCount}
                  <span className="sr-only"> waiting</span>
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <search className="shrink-0 px-3 pt-2 pb-1">
        <InputGroup>
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="text"
            enterKeyHint="search"
            aria-label="Search conversations"
            placeholder="Search visitors and messages"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setQuery("");
            }}
          />
          {query && (
            <InputGroupAddon align="inline-end">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <InputGroupButton
                      size="icon-xs"
                      aria-label="Clear search"
                      onClick={() => setQuery("")}
                    />
                  }
                >
                  <XIcon />
                </TooltipTrigger>
                <TooltipContent>Clear search</TooltipContent>
              </Tooltip>
            </InputGroupAddon>
          )}
        </InputGroup>
      </search>
      {TABS.map(({ value, label }) => (
        <TabsContent key={value} value={value} className="min-h-0 flex-1">
          <ScrollArea className="h-full">
            {lists[value].length ? (
              <ConversationList
                label={`${label} conversations`}
                conversations={lists[value]}
                scope={query}
                selectedId={selected?.id ?? null}
                selectOnFocus={selectOnFocus}
                now={now}
                onSelect={model.open}
              />
            ) : (
              <Empty className="py-12">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    {query ? <SearchIcon /> : <InboxIcon />}
                  </EmptyMedia>
                  <EmptyTitle>
                    {query
                      ? "No matching conversations"
                      : emptyCopy[value].title}
                  </EmptyTitle>
                  <EmptyDescription>
                    {query
                      ? `Nothing in ${label} matches “${query.trim()}”. Try a city or a word from a message.`
                      : emptyCopy[value].description}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </ScrollArea>
        </TabsContent>
      ))}
    </Tabs>
  );
}

function NoConversationSelected() {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <MessagesSquareIcon />
        </EmptyMedia>
        <EmptyTitle>No conversation selected</EmptyTitle>
        <EmptyDescription>
          Pick a conversation from the list to read and reply.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function DetailsButton({
  pressed,
  onClick,
}: {
  pressed?: boolean;
  onClick: () => void;
}) {
  const label = pressed ? "Hide visitor details" : "Show visitor details";
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={label}
            aria-pressed={pressed}
            onClick={onClick}
          />
        }
      >
        <PanelRightIcon />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Tablets and phones: visitor details slide in from the right. */
function DetailsSheet({
  conversation,
  open,
  onOpenChange,
}: {
  conversation: Conversation;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-sm">
        <SheetHeader className="border-b">
          <SheetTitle>Details</SheetTitle>
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1">
          <VisitorDetails conversation={conversation} />
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}

function storage() {
  // localStorage can throw (private mode, blocked site data): fall back to memory.
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** Wide inbox: list | thread | visitor details, resizable, layout remembered. */
function DesktopInbox({ model }: { model: InboxModel }) {
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: "inbox-panes",
    storage: storage(),
  });
  const detailsPanel = usePanelRef();
  const [detailsVisible, setDetailsVisible] = useState(true);
  const toggleDetails = () => {
    const panel = detailsPanel.current;
    if (!panel) return;
    if (panel.isCollapsed()) panel.expand();
    else panel.collapse();
  };

  return (
    <ResizablePanelGroup
      id="inbox-panes"
      defaultLayout={defaultLayout}
      onLayoutChanged={onLayoutChanged}
    >
      <ResizablePanel id="list" defaultSize={340} minSize={300} maxSize="40%">
        <Card variant="pane">
          <ListPane model={model} selectOnFocus />
        </Card>
      </ResizablePanel>
      <ResizableHandle variant="gap" />
      <ResizablePanel id="thread" minSize={400}>
        <Card variant="pane">
          {model.selected ? (
            <ConversationView
              conversation={model.selected}
              actions={model.actions}
              ownerTyping={model.ownerTyping}
              detailsToggle={
                <DetailsButton
                  pressed={detailsVisible}
                  onClick={toggleDetails}
                />
              }
            />
          ) : (
            <NoConversationSelected />
          )}
        </Card>
      </ResizablePanel>
      <ResizableHandle
        variant="gap"
        className={detailsVisible ? undefined : "w-0"}
      />
      <ResizablePanel
        id="details"
        panelRef={detailsPanel}
        defaultSize={300}
        minSize={280}
        maxSize={400}
        collapsible
        collapsedSize={0}
        onResize={(size) => setDetailsVisible(size.asPercentage > 0)}
      >
        <Card
          variant="pane"
          role="complementary"
          aria-label="Visitor details"
          // Collapsed, the pane is gone, border and all.
          className={detailsVisible ? undefined : "hidden"}
        >
          <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b pr-3 pl-4">
            <h2 className="text-base font-semibold">Details</h2>
            <TooltipButton
              variant="ghost"
              size="icon-sm"
              label="Hide visitor details"
              onClick={toggleDetails}
            >
              <XIcon />
            </TooltipButton>
          </div>
          <ScrollArea className="min-h-0 flex-1">
            {model.selected ? (
              <VisitorDetails conversation={model.selected} />
            ) : (
              <p className="p-4 text-sm text-muted-foreground">
                Visitor details appear here when you open a conversation.
              </p>
            )}
          </ScrollArea>
        </Card>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

/** Medium inbox: list | thread, visitor details in a sheet. */
function TabletInbox({ model }: { model: InboxModel }) {
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: "inbox-panes-tablet",
    storage: storage(),
  });
  const [detailsOpen, setDetailsOpen] = useState(false);
  return (
    <>
      <ResizablePanelGroup
        id="inbox-panes-tablet"
        defaultLayout={defaultLayout}
        onLayoutChanged={onLayoutChanged}
      >
        <ResizablePanel id="list" defaultSize={320} minSize={280} maxSize="50%">
          <Card variant="pane">
            <ListPane model={model} selectOnFocus />
          </Card>
        </ResizablePanel>
        <ResizableHandle variant="gap" />
        <ResizablePanel id="thread" minSize={360}>
          <Card variant="pane">
            {model.selected ? (
              <ConversationView
                conversation={model.selected}
                actions={model.actions}
                ownerTyping={model.ownerTyping}
                detailsToggle={
                  <DetailsButton onClick={() => setDetailsOpen(true)} />
                }
              />
            ) : (
              <NoConversationSelected />
            )}
          </Card>
        </ResizablePanel>
      </ResizablePanelGroup>
      {model.selected && (
        <DetailsSheet
          conversation={model.selected}
          open={detailsOpen}
          onOpenChange={setDetailsOpen}
        />
      )}
    </>
  );
}

/** Narrow inbox: the list, or the open conversation with a back button. */
function PhoneInbox({ model }: { model: InboxModel }) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  if (!model.selected) {
    return (
      <Card variant="pane">
        <ListPane model={model} selectOnFocus={false} />
      </Card>
    );
  }
  return (
    <>
      <Card variant="pane">
        <ConversationView
          conversation={model.selected}
          actions={model.actions}
          ownerTyping={model.ownerTyping}
          onBack={model.close}
          detailsToggle={<DetailsButton onClick={() => setDetailsOpen(true)} />}
        />
      </Card>
      <DetailsSheet
        conversation={model.selected}
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
      />
    </>
  );
}

/**
 * The owner's inbox. Built on shadcn's former "Mail" example: the frame and
 * panes come from `mail.tsx`, the rows from `mail-list.tsx`, the thread from
 * `mail-display.tsx`. Conversations come from `dashboard.conversations.*`.
 */
export function Inbox({ owner }: { owner: OwnerProfile }) {
  const { data: settings } = useSuspenseQuery(
    orpc.dashboard.settings.get.queryOptions(),
  );
  const agent = useMemo<AgentProfile>(
    () => ({
      name: settings.agentName,
      avatarUrl: settings.avatarUrl,
      // The widget key seeds the generated avatar everywhere (the public
      // embed has no workspace ID), so the inbox, Home and the widget match.
      avatarSeed: settings.widgetKey,
      on: settings.agentOn,
    }),
    [
      settings.agentName,
      settings.avatarUrl,
      settings.widgetKey,
      settings.agentOn,
    ],
  );
  const [measureRef, layout] = useInboxLayout();
  const now = useNow();
  const { conversations: loaded, actions } = useInboxConversations(
    settings.agentName,
  );
  const typingIds = useVisitorTyping();
  const conversations = loaded.map((c) =>
    typingIds.has(c.id) ? { ...c, typing: true } : c,
  );
  const [selectedId, select] = useSelectedConversationId();
  const [tab, setTab] = useState<InboxTab>("open");
  const [query, setQuery] = useState("");

  // Beside the list, the first conversation opens by default; phones show the list.
  const fromUrl = conversations.find((c) => c.id === selectedId) ?? null;
  const sorted = sortConversations(conversations);
  const firstInTab =
    sorted.find((c) => inTab(c, tab) && matchesSearch(c, query)) ?? null;
  const summary = fromUrl ?? (layout && layout !== "phone" ? firstInTab : null);
  const history = useConversationHistory(summary?.id ?? null);
  const { ownerTyping, streamingReplies } = useConversationRoom(
    summary?.id ?? null,
  );
  // The loaded history is the fresher copy; the list entry stands in meanwhile.
  const selected =
    summary &&
    (history
      ? { ...history, typing: summary.typing, replies: streamingReplies }
      : summary);
  // New visitor messages in the open conversation (focused tab) stay read.
  const { setOpenConversation } = useDashboardRealtime();
  const openId = selected?.id ?? null;
  useEffect(() => {
    setOpenConversation(openId);
    return () => setOpenConversation(null);
  }, [openId, setOpenConversation]);

  const lists = Object.fromEntries(
    TABS.map(({ value }) => [
      value,
      sorted
        .map((c) => (c.id === selected?.id ? selected : c))
        .filter((c) => inTab(c, value) && matchesSearch(c, query)),
    ]),
  ) as Record<InboxTab, Conversation[]>;

  const pin = (id: string) => {
    if (!fromUrl) select(id, { replace: true });
  };

  // The open conversation counts as read; marking happens when you leave it.
  const view = (c: Conversation) =>
    c.id === selected?.id && c.unread ? { ...c, unread: false } : c;

  const model: InboxModel = {
    now,
    tab,
    setTab,
    query,
    setQuery,
    lists: {
      open: lists.open.map(view),
      waiting: lists.waiting.map(view),
      closed: lists.closed.map(view),
    },
    waitingCount: conversations.filter((c) => c.state === "waiting").length,
    selected: selected && view(selected),
    open: (id) => {
      if (selected) actions.markRead(selected.id);
      actions.markRead(id);
      select(id);
    },
    close: () => {
      if (selected) actions.markRead(selected.id);
      select(null);
    },
    ownerTyping,
    actions: {
      ...actions,
      // Acting on the default (first) conversation pins it in the URL, so it
      // stays open when the action re-sorts the list.
      takeOver: (id) => (pin(id), actions.takeOver(id)),
      close: (id) => (pin(id), actions.close(id)),
      handBack: (id) => (pin(id), actions.handBack(id)),
      sendReply: (id, body) => (pin(id), actions.sendReply(id, body)),
    },
  };

  let content: ReactNode;
  if (!layout) content = <InboxSkeleton />;
  else if (layout === "desktop") content = <DesktopInbox model={model} />;
  else if (layout === "tablet") content = <TabletInbox model={model} />;
  else content = <PhoneInbox model={model} />;

  return (
    <AgentProvider agent={agent} owner={owner}>
      <div ref={measureRef} className="flex h-full min-h-0 flex-col">
        {/* The panes are cards on the tinted page, like Home's sections. */}
        <div
          className={cn(
            "flex min-h-0 flex-1 flex-col",
            layout === "phone" ? "p-2" : "p-4",
          )}
        >
          {content}
        </div>
      </div>
    </AgentProvider>
  );
}
