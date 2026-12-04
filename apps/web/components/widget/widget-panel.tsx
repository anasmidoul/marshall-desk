"use client";

import {
  BookOpenIcon,
  ChevronDownIcon,
  SendHorizontalIcon,
  UserRoundIcon,
} from "lucide-react";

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
 * The open widget: header, greeting, suggested questions, "Talk to a human"
 * and the composer. Presentational only; the embed iframe wires the actions.
 * Must sit inside an element with `data-widget-color`.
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
  const questions = agentOn && !exchange ? suggestedQuestions.slice(0, 4) : [];
  const title = agentOn ? agentName : workspaceName;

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
          <p className="truncate font-display text-lg leading-6">{title}</p>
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

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {agentOn && (
          <Badge variant="widget-note">
            <BookOpenIcon aria-hidden />
            Answers only from our knowledge base
          </Badge>
        )}

        <AgentReply
          name={title}
          agentOn={agentOn}
          avatarUrl={avatarUrl}
          avatarSeed={avatarSeed}
        >
          {greeting}
        </AgentReply>

        {exchange && (
          <>
            <Bubble variant="widget" align="end">
              <BubbleContent>{exchange.question}</BubbleContent>
            </Bubble>
            {agentOn && (
              <AgentReply
                name={title}
                agentOn
                avatarUrl={avatarUrl}
                avatarSeed={avatarSeed}
              >
                {exchange.answer}
              </AgentReply>
            )}
          </>
        )}

        {questions.length > 0 && (
          <ul
            aria-label="Suggested questions"
            className="flex flex-col items-end gap-2"
          >
            {questions.map((question) => (
              <li key={question} className="max-w-[85%]">
                <Button
                  variant="widget-suggestion"
                  size="chip"
                  tabIndex={preview ? -1 : undefined}
                  aria-disabled={preview || undefined}
                >
                  {question}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex shrink-0 flex-col gap-2 border-t p-3">
        {agentOn && (
          <Button
            variant="widget-quiet"
            size="sm"
            tabIndex={preview ? -1 : undefined}
            aria-disabled={preview || undefined}
            className="self-center"
          >
            <UserRoundIcon data-icon="inline-start" />
            Talk to a human
          </Button>
        )}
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
    </section>
  );
}

/** A message on the agent's side: name above, avatar beside. */
function AgentReply({
  name,
  agentOn,
  avatarUrl,
  avatarSeed,
  children,
}: {
  name: string;
  agentOn: boolean;
  avatarUrl?: string | null;
  avatarSeed: string;
  children: string;
}) {
  return (
    <Message>
      <MessageAvatar>
        {agentOn ? (
          <WidgetAvatar avatarUrl={avatarUrl} seed={avatarSeed} />
        ) : (
          <span className="flex size-8 items-center justify-center">
            <UserRoundIcon className="size-3.5" aria-hidden />
          </span>
        )}
      </MessageAvatar>
      <MessageContent className="gap-1">
        <MessageHeader className="px-1">
          <span className="truncate">{name}</span>
        </MessageHeader>
        <Bubble variant="widget-reply">
          <BubbleContent className="whitespace-pre-wrap">
            {children}
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}
