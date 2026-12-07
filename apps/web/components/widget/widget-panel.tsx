"use client";

import {
  ArrowRightIcon,
  BookOpenIcon,
  ChevronDownIcon,
  SendHorizontalIcon,
  UserRoundIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageHeader,
} from "@/components/ui/message";
import { cn } from "@/lib/utils";

import { WidgetAvatar } from "./widget-avatar";

export type WidgetPanelProps = {
  agentName: string;
  avatarUrl?: string | null;
  /** Seeds the generated avatar when none is uploaded. */
  avatarSeed: string;
  workspaceName: string;
  greeting: string;
  /** Up to four; shown only while the agent is on. */
  suggestedQuestions: string[];
  /** Whether the agent is actually on (switch on and a knowledge source Ready). */
  agentOn: boolean;
  /** The visitor's first message and the reply; the chips are gone by then. */
  exchange?: { question: string; answer: string };
  /** In the dashboard preview the chips and composer are shown but inert. */
  preview?: boolean;
  onClose?: () => void;
  className?: string;
};

/**
 * The open widget as the dashboard preview shows it: header, greeting,
 * suggested questions, "Talk to a human" and an inert composer. The embed
 * iframe composes the same parts (WidgetFrame, WidgetAgentMessage, …) around
 * a real conversation. Must sit inside an element with `data-widget-color`.
 */
export function WidgetPanel({
  agentName,
  avatarUrl,
  avatarSeed,
  workspaceName,
  greeting,
  suggestedQuestions,
  agentOn,
  exchange,
  preview = false,
  onClose,
  className,
}: WidgetPanelProps) {
  const questions = agentOn && !exchange ? suggestedQuestions : [];
  const identity = { agentName, workspaceName, agentOn, avatarUrl, avatarSeed };

  return (
    <WidgetFrame {...identity} onClose={onClose} className={className}>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {agentOn && <WidgetKnowledgeNote />}

        <WidgetAgentMessage {...identity}>
          <WidgetPlainText>{greeting}</WidgetPlainText>
        </WidgetAgentMessage>

        {exchange && (
          <>
            <WidgetVisitorMessage>{exchange.question}</WidgetVisitorMessage>
            {agentOn && (
              <WidgetAgentMessage {...identity}>
                <WidgetPlainText>{exchange.answer}</WidgetPlainText>
              </WidgetAgentMessage>
            )}
          </>
        )}

        <WidgetSuggestedQuestions questions={questions} inert={preview} />
      </div>

      <div className="flex shrink-0 flex-col gap-2 border-t p-3">
        {agentOn && <WidgetTalkToHuman inert={preview} />}
        <div className="flex items-center gap-2 rounded-full border bg-background py-1 pr-1 pl-4">
          <span className="flex-1 truncate text-muted-foreground">
            Write a message…
          </span>
          <Button
            variant="widget"
            size="icon"
            tabIndex={preview ? -1 : undefined}
            aria-disabled={preview || undefined}
            aria-label="Send"
          >
            <SendHorizontalIcon />
          </Button>
        </div>
      </div>
    </WidgetFrame>
  );
}

/** Who the visitor is talking to: the agent while it's on, the workspace otherwise. */
export type WidgetIdentity = {
  agentName: string;
  workspaceName: string;
  agentOn: boolean;
  avatarUrl?: string | null;
  avatarSeed: string;
};

function identityTitle({ agentOn, agentName, workspaceName }: WidgetIdentity) {
  return agentOn ? agentName : workspaceName;
}

/** The panel's shell: rounded card and the colored header with the close button. */
export function WidgetFrame({
  onClose,
  className,
  children,
  ...identity
}: WidgetIdentity & {
  onClose?: () => void;
  className?: string;
  children: ReactNode;
}) {
  const { agentOn, avatarUrl, avatarSeed } = identity;
  const title = identityTitle(identity);

  return (
    <section
      aria-label={title}
      className={cn(
        "flex min-h-0 flex-col overflow-hidden rounded-2xl bg-background text-sm text-foreground shadow-widget ring-1 ring-foreground/10",
        className,
      )}
    >
      <header className="flex shrink-0 items-center gap-3 bg-widget px-4 py-4 text-widget-foreground">
        {agentOn ? (
          <WidgetAvatar
            avatarUrl={avatarUrl}
            seed={avatarSeed}
            className="size-11 ring-1 ring-widget-foreground/25"
          />
        ) : (
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-widget-foreground/15">
            <UserRoundIcon className="size-5" aria-hidden />
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate font-display text-lg leading-6">{title}</h2>
          <p className="flex items-center gap-1.5 text-xs text-widget-foreground/85">
            {agentOn && (
              <span
                aria-hidden
                className="size-1.5 shrink-0 rounded-full bg-widget-foreground"
              />
            )}
            <span className="truncate">
              {agentOn ? "Replies right away" : "A person will reply here"}
            </span>
          </p>
        </div>
        <Button
          variant="widget-header"
          size="icon-sm"
          onClick={onClose}
          aria-label="Close"
        >
          <ChevronDownIcon />
        </Button>
      </header>
      {children}
    </section>
  );
}

/** The centered note shown while the agent is on. */
export function WidgetKnowledgeNote() {
  return (
    <Badge variant="widget-note">
      <BookOpenIcon aria-hidden />
      Answers only from our knowledge base
    </Badge>
  );
}

/** Plain text with its line breaks kept (the greeting, visitor messages). */
export function WidgetPlainText({ children }: { children: string }) {
  return <span className="whitespace-pre-wrap">{children}</span>;
}

/** A message from the agent (or, with the agent off, the workspace): name above, avatar beside. */
export function WidgetAgentMessage({
  children,
  ...identity
}: WidgetIdentity & { children: ReactNode }) {
  return (
    <WidgetReply
      name={identityTitle(identity)}
      avatar={<WidgetAgentAvatar {...identity} />}
    >
      {children}
    </WidgetReply>
  );
}

/** The agent's avatar while it's on; a person icon for the workspace otherwise. */
export function WidgetAgentAvatar({
  agentOn,
  avatarUrl,
  avatarSeed,
}: WidgetIdentity) {
  return agentOn ? (
    <WidgetAvatar avatarUrl={avatarUrl} seed={avatarSeed} />
  ) : (
    <span className="flex size-8 items-center justify-center">
      <UserRoundIcon className="size-3.5" aria-hidden />
    </span>
  );
}

/** A message on the business's side of the conversation. */
export function WidgetReply({
  name,
  avatar,
  children,
}: {
  name: string;
  avatar: ReactNode;
  children: ReactNode;
}) {
  return (
    <Message>
      <MessageAvatar>{avatar}</MessageAvatar>
      <MessageContent className="min-w-0 gap-1">
        <MessageHeader className="px-1">
          <span className="truncate">{name}</span>
        </MessageHeader>
        <Bubble variant="widget-reply">
          <BubbleContent>{children}</BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}

/** The visitor's own message, in the widget color on the right. */
export function WidgetVisitorMessage({
  pending = false,
  children,
}: {
  /** Sending: shown dimmed until the server has it. */
  pending?: boolean;
  children: string;
}) {
  return (
    <Bubble
      variant="widget"
      align="end"
      className={cn(pending && "opacity-60")}
    >
      <BubbleContent>
        <WidgetPlainText>{children}</WidgetPlainText>
      </BubbleContent>
    </Bubble>
  );
}

/**
 * Suggested questions as one list card under the greeting (aligned with the
 * bubbles), a row per question; nothing when the list is empty.
 */
export function WidgetSuggestedQuestions({
  questions,
  onSelect,
  inert = false,
}: {
  questions: string[];
  onSelect?: (question: string) => void;
  /** The dashboard preview: shown but not focusable. */
  inert?: boolean;
}) {
  const shown = questions.slice(0, 4);
  if (shown.length === 0) return null;
  return (
    <ul
      aria-label="Suggested questions"
      className="ml-10 flex shrink-0 flex-col divide-y overflow-hidden rounded-xl border bg-background"
    >
      {shown.map((question) => (
        <li key={question}>
          <Button
            variant="widget-suggestion"
            size="row"
            tabIndex={inert ? -1 : undefined}
            aria-disabled={inert || undefined}
            onClick={inert ? undefined : () => onSelect?.(question)}
          >
            {question}
            <ArrowRightIcon aria-hidden />
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** "Talk to a human": shown only while the agent is on. */
export function WidgetTalkToHuman({
  onClick,
  disabled = false,
  inert = false,
}: {
  onClick?: () => void;
  disabled?: boolean;
  inert?: boolean;
}) {
  return (
    <Button
      variant="widget-quiet"
      size="sm"
      tabIndex={inert ? -1 : undefined}
      aria-disabled={inert || undefined}
      disabled={disabled}
      onClick={inert ? undefined : onClick}
      className="self-center"
    >
      <UserRoundIcon data-icon="inline-start" />
      Talk to a human
    </Button>
  );
}
