"use client";

import type { ConversationMessage } from "@marshal-desk/shared";
import { useMemo } from "react";
import { Streamdown } from "streamdown";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import {
  Message,
  MessageAvatar,
  MessageContent,
} from "@/components/ui/message";
import { TypingDots } from "@/components/ui/typing-dots";
import { generatedAvatar } from "@/lib/avatar";

import {
  WidgetAgentMessage,
  WidgetPlainText,
  WidgetReply,
  WidgetVisitorMessage,
  type WidgetIdentity,
} from "./widget-panel";

/** Agent and owner replies render Markdown; visitor messages stay plain text. */
export function WidgetMarkdown({ children }: { children: string }) {
  return (
    <Streamdown mode="static" className="space-y-2">
      {children}
    </Streamdown>
  );
}

/** An owner reply: first name and a generated `glass` avatar. */
export function WidgetOwnerMessage({
  name,
  children,
}: {
  name: string;
  children: string;
}) {
  const avatar = useMemo(() => generatedAvatar(`owner:${name}`), [name]);
  return (
    <WidgetReply
      name={name}
      avatar={
        <Avatar>
          <AvatarImage src={avatar} alt="" />
          <AvatarFallback />
        </Avatar>
      }
    >
      <WidgetMarkdown>{children}</WidgetMarkdown>
    </WidgetReply>
  );
}

/** A short centered line: a handoff, a takeover, a close. */
export function WidgetNotice({ children }: { children: string }) {
  return (
    <p className="mx-auto max-w-[85%] px-2 py-1 text-center text-xs text-muted-foreground">
      {children}
    </p>
  );
}

export const CLOSED_NOTICE = "This conversation was closed.";

function systemText(message: ConversationMessage): string {
  switch (message.event) {
    case "takeover":
      return message.authorName
        ? `${message.authorName} joined the conversation`
        : message.body;
    case "closed":
      return CLOSED_NOTICE;
    default:
      return message.body;
  }
}

/**
 * One conversation message. The conversation's first agent message is the
 * greeting, which the owner wrote as plain text; later agent messages are
 * Markdown.
 */
export function WidgetConversationMessage({
  message,
  isGreeting,
  identity,
}: {
  message: ConversationMessage;
  isGreeting: boolean;
  identity: WidgetIdentity;
}) {
  switch (message.sender) {
    case "visitor":
      return <WidgetVisitorMessage>{message.body}</WidgetVisitorMessage>;
    case "agent":
      return (
        <WidgetAgentMessage {...identity}>
          {isGreeting ? (
            <WidgetPlainText>{message.body}</WidgetPlainText>
          ) : (
            <WidgetMarkdown>{message.body}</WidgetMarkdown>
          )}
        </WidgetAgentMessage>
      );
    case "owner":
      return (
        <WidgetOwnerMessage name={message.authorName ?? identity.workspaceName}>
          {message.body}
        </WidgetOwnerMessage>
      );
    case "system":
      return <WidgetNotice>{systemText(message)}</WidgetNotice>;
  }
}

/** "Tess is typing…" under the conversation: three dots, still under reduced motion. */
/**
 * The owner is typing: a reply bubble with three pulsing dots beside their
 * avatar, like a message about to arrive. The name is for screen readers.
 */
export function WidgetTypingIndicator({ name }: { name: string }) {
  const avatar = useMemo(() => generatedAvatar(`owner:${name}`), [name]);
  return (
    <Message role="status" aria-live="polite">
      <MessageAvatar>
        <Avatar>
          <AvatarImage src={avatar} alt="" />
          <AvatarFallback />
        </Avatar>
      </MessageAvatar>
      <MessageContent className="min-w-0">
        <Bubble variant="widget-reply">
          <BubbleContent className="text-muted-foreground">
            <TypingDots />
            <span className="sr-only">{name} is typing</span>
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}
