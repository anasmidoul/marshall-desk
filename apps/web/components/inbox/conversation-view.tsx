"use client";

import {
  ArrowLeftIcon,
  CircleCheckIcon,
  HandIcon,
  Undo2Icon,
  UserRoundCheckIcon,
} from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";

import { useAgent } from "@/components/inbox/agent-context";
import { VisitorAvatar } from "@/components/inbox/avatars";
import { STATE_BADGE_VARIANT } from "@/components/inbox/conversation-list";
import { ConversationThread } from "@/components/inbox/conversation-thread";
import { STATE_LABELS } from "@/components/inbox/format";
import { type Conversation } from "@/components/inbox/mock-data";
import { ReplyComposer } from "@/components/inbox/reply-composer";
import type { InboxActions } from "@/components/inbox/use-inbox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

function ToolbarButton({
  label,
  tooltip,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { label: string; tooltip?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button aria-label={label} {...props} />}>
        {children}
      </TooltipTrigger>
      <TooltipContent>{tooltip ?? label}</TooltipContent>
    </Tooltip>
  );
}

function StateActions({
  conversation,
  actions,
}: {
  conversation: Conversation;
  actions: InboxActions;
}) {
  const agent = useAgent();
  const { id, state } = conversation;
  if (state === "closed") return null;

  const handBack = (state === "waiting" || state === "human") && (
    <ToolbarButton
      variant="outline"
      label={`Hand back to ${agent.name}`}
      tooltip={
        agent.on ? undefined : `${agent.name} is off. Turn it on to hand back.`
      }
      disabled={!agent.on}
      onClick={() => actions.handBack(id)}
    >
      <Undo2Icon data-icon="inline-start" />
      <span className="hidden @md:inline">
        Hand back
        <span className="hidden @3xl:inline"> to {agent.name}</span>
      </span>
    </ToolbarButton>
  );

  return (
    <>
      {state === "agent" && (
        <ToolbarButton
          variant="secondary"
          label="Take over"
          tooltip={`Reply yourself; ${agent.name} stops answering`}
          onClick={() => actions.takeOver(id)}
        >
          <UserRoundCheckIcon data-icon="inline-start" />
          <span className="hidden @md:inline">Take over</span>
        </ToolbarButton>
      )}
      {handBack}
      <ToolbarButton
        variant="outline"
        label="Close conversation"
        onClick={() => actions.close(id)}
      >
        <CircleCheckIcon data-icon="inline-start" />
        <span className="hidden @md:inline">Close</span>
      </ToolbarButton>
    </>
  );
}

function WaitingBanner({
  conversation,
  onTakeOver,
}: {
  conversation: Conversation;
  onTakeOver: () => void;
}) {
  const agent = useAgent();
  const handoff = conversation.messages.findLast(
    (message) =>
      message.author === "system" && message.event.type === "handoff",
  );
  const visitorAsked =
    handoff?.author === "system" &&
    handoff.event.type === "handoff" &&
    handoff.event.reason === "visitor_asked";
  return (
    <Alert
      variant="accent"
      role="status"
      className="@lg:has-[>svg]:grid-cols-[auto_1fr_auto]"
    >
      <HandIcon />
      <AlertTitle>
        {visitorAsked
          ? `${conversation.visitor.label} asked for a person`
          : `${agent.name} couldn't answer`}
      </AlertTitle>
      <AlertDescription>
        Reply to take over, or hand the conversation back to {agent.name}.
      </AlertDescription>
      <div className="col-start-2 mt-2 flex @lg:col-start-3 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:ml-3 @lg:self-center">
        <Button size="sm" onClick={onTakeOver}>
          <UserRoundCheckIcon data-icon="inline-start" />
          Take over
        </Button>
      </div>
    </Alert>
  );
}

/** Keeps the newest message in view on open, on new messages and while typing shows. */
function useScrollToEnd(conversation: Conversation) {
  const endRef = useRef<HTMLDivElement>(null);
  const shownId = useRef<string | null>(null);
  const count = conversation.messages.length;
  useLayoutEffect(() => {
    const viewport = endRef.current?.closest<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    );
    if (!viewport) return;
    const sameConversation = shownId.current === conversation.id;
    shownId.current = conversation.id;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    viewport.scrollTo({
      top: viewport.scrollHeight,
      behavior: sameConversation && !reduced ? "smooth" : "instant",
    });
  }, [conversation.id, count, conversation.typing]);
  return endRef;
}

/** The open conversation: toolbar, messages, Waiting notice, reply box. */
export function ConversationView({
  conversation,
  actions,
  onBack,
  detailsToggle,
}: {
  conversation: Conversation;
  actions: InboxActions;
  /** Phones: back to the list. */
  onBack?: () => void;
  /** The button that shows visitor details (pane toggle or sheet trigger). */
  detailsToggle: ReactNode;
}) {
  const endRef = useScrollToEnd(conversation);

  return (
    <section
      aria-label={`Conversation with ${conversation.visitor.label}`}
      className="@container flex h-full min-h-0 flex-col"
    >
      <header className="flex h-16 shrink-0 items-center gap-3 border-b px-3 md:px-4">
        {onBack && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Back to conversations"
            className="-ml-1"
            onClick={onBack}
          >
            <ArrowLeftIcon />
          </Button>
        )}
        <VisitorAvatar
          visitor={conversation.visitor}
          size="lg"
          // A phone-wide thread keeps the room for the name.
          className="hidden @sm:flex"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="truncate text-base leading-5 font-semibold">
            {conversation.visitor.label}
          </h2>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <Badge variant={STATE_BADGE_VARIANT[conversation.state]}>
              {STATE_LABELS[conversation.state]}
            </Badge>
            <span className="truncate">
              {conversation.visitor.city}, {conversation.visitor.country}
            </span>
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <StateActions conversation={conversation} actions={actions} />
          {detailsToggle}
        </div>
      </header>
      <ScrollArea className="min-h-0 flex-1">
        <ConversationThread conversation={conversation} />
        <div ref={endRef} />
      </ScrollArea>
      <ReplyComposer
        key={conversation.id}
        conversation={conversation}
        onSend={(reply) => actions.sendReply(conversation.id, reply)}
        notice={
          conversation.state === "waiting" && (
            <WaitingBanner
              conversation={conversation}
              onTakeOver={() => actions.takeOver(conversation.id)}
            />
          )
        }
      />
    </section>
  );
}
