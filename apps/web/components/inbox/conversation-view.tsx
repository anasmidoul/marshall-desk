"use client";

import {
  ArrowLeftIcon,
  CircleAlertIcon,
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
import type { Conversation } from "@/components/inbox/model";
import { ReplyComposer } from "@/components/inbox/reply-composer";
import type { OwnerTyping } from "@/components/inbox/use-conversation-room";
import type { InboxActions } from "@/components/inbox/use-inbox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TooltipButton } from "@/components/dashboard/tooltip-button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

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

  return (
    <>
      {state === "agent" && (
        <TooltipButton
          variant="secondary"
          label="Take over"
          tooltip={`Reply yourself; ${agent.name} stops answering`}
          disabled={actions.isPending(id)}
          onClick={() => actions.takeOver(id)}
        >
          <UserRoundCheckIcon data-icon="inline-start" />
          <span className="hidden @md:inline">Take over</span>
        </TooltipButton>
      )}
      {(state === "waiting" || state === "human") && (
        <HandBackButton
          agentName={agent.name}
          agentOn={agent.on}
          disabled={actions.isPending(id)}
          onClick={() => actions.handBack(id)}
        />
      )}
      <TooltipButton
        variant="outline"
        label="Close conversation"
        disabled={actions.isPending(id)}
        onClick={() => actions.close(id)}
      >
        <CircleCheckIcon data-icon="inline-start" />
        <span className="hidden @md:inline">Close</span>
      </TooltipButton>
    </>
  );
}

/**
 * Hand back (Waiting or Human → Agent). While the agent is off it stays
 * visible but disabled, and its tooltip says why; a disabled button gets
 * no pointer events, so the tooltip hangs on a focusable wrapper.
 */
function HandBackButton({
  agentName,
  agentOn,
  disabled,
  onClick,
}: {
  agentName: string;
  agentOn: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const content = (
    <>
      <Undo2Icon data-icon="inline-start" />
      <span className="hidden @md:inline">Hand back</span>
    </>
  );
  if (agentOn) {
    return (
      <TooltipButton
        variant="outline"
        label={`Hand back to ${agentName}`}
        tooltip={`${agentName} answers the visitor's next message`}
        disabled={disabled}
        onClick={onClick}
      >
        {content}
      </TooltipButton>
    );
  }
  const reason = `Switch ${agentName} on and add a Ready knowledge source to hand back`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            aria-label={reason}
            className="flex rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        }
      >
        <Button variant="outline" disabled aria-hidden tabIndex={-1}>
          {content}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  );
}

function WaitingBanner({
  conversation,
  pending,
  onTakeOver,
}: {
  conversation: Conversation;
  pending: boolean;
  onTakeOver: () => void;
}) {
  return (
    <Alert
      variant="accent"
      role="status"
      className="@lg:has-[>svg]:grid-cols-[auto_1fr_auto]"
    >
      <HandIcon />
      <AlertTitle>{conversation.visitor.label} is waiting for you</AlertTitle>
      <AlertDescription>Reply to take over the conversation.</AlertDescription>
      <div className="col-start-2 mt-2 flex @lg:col-start-3 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:ml-3 @lg:self-center">
        <Button size="sm" disabled={pending} onClick={onTakeOver}>
          <UserRoundCheckIcon data-icon="inline-start" />
          Take over
        </Button>
      </div>
    </Alert>
  );
}

function ActionError({ message }: { message: string }) {
  return (
    <Alert variant="destructive" role="alert">
      <CircleAlertIcon />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

/** Within this many pixels of the bottom, a growing reply keeps the view pinned there. */
const PINNED_PX = 64;

/** Keeps the newest message in view on open, on new messages and while typing shows. */
function useScrollToEnd(conversation: Conversation) {
  const endRef = useRef<HTMLDivElement>(null);
  const shownId = useRef<string | null>(null);
  const count = conversation.messages?.length ?? 0;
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

  // While the agent's reply grows, stay at the bottom unless the owner
  // scrolled up to read.
  const replies = conversation.replies ?? [];
  const streamed = replies.map((reply) => reply.text).join("\u0000");
  const pinned = useRef(true);
  useLayoutEffect(() => {
    const viewport = endRef.current?.closest<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    );
    if (!viewport) return;
    const onScroll = () => {
      pinned.current =
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <
        PINNED_PX;
    };
    viewport.addEventListener("scroll", onScroll, { passive: true });
    return () => viewport.removeEventListener("scroll", onScroll);
  }, [conversation.id]);
  useLayoutEffect(() => {
    if (!pinned.current) return;
    const viewport = endRef.current?.closest<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    );
    viewport?.scrollTo({ top: viewport.scrollHeight, behavior: "instant" });
  }, [streamed, replies.length]);
  return endRef;
}

/** The open conversation: toolbar, messages, Waiting notice, reply box. */
export function ConversationView({
  conversation,
  actions,
  onBack,
  detailsToggle,
  ownerTyping,
}: {
  conversation: Conversation;
  actions: InboxActions;
  /** The owner's typing, sent to the visitor. */
  ownerTyping?: OwnerTyping;
  /** Phones: back to the list. */
  onBack?: () => void;
  /** The button that shows visitor details (pane toggle or sheet trigger). */
  detailsToggle: ReactNode;
}) {
  const endRef = useScrollToEnd(conversation);
  const { visitor } = conversation;
  const location = [visitor.city, visitor.country].filter(Boolean).join(", ");
  const error =
    actions.error?.id === conversation.id ? actions.error.message : null;

  return (
    <section
      aria-label={`Conversation with ${conversation.visitor.label}`}
      className="@container flex h-full min-h-0 flex-col"
    >
      <header className="flex h-16 shrink-0 items-center gap-3 border-b px-3 md:px-4">
        {onBack && (
          <TooltipButton
            variant="ghost"
            size="icon"
            label="Back to conversations"
            className="-ml-1"
            onClick={onBack}
          >
            <ArrowLeftIcon />
          </TooltipButton>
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
            {location && <span className="truncate">{location}</span>}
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
        typing={ownerTyping}
        onSend={(body) => actions.sendReply(conversation.id, body)}
        notice={
          <>
            {error && <ActionError message={error} />}
            {conversation.state === "waiting" && (
              <WaitingBanner
                conversation={conversation}
                pending={actions.isPending(conversation.id)}
                onTakeOver={() => actions.takeOver(conversation.id)}
              />
            )}
          </>
        }
      />
    </section>
  );
}
