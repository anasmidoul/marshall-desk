"use client";

import type { ConversationMessage } from "@marshal-desk/shared";
import { useMemo, type ReactNode } from "react";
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
  WidgetAgentAvatar,
  WidgetAgentMessage,
  WidgetPlainText,
  WidgetReply,
  WidgetVisitorMessage,
  type WidgetIdentity,
} from "./widget-panel";

/**
 * Agent and owner replies render Markdown; visitor messages stay plain text.
 * A reply still being written renders in streaming mode, which completes
 * unfinished Markdown (an open `**`, a half table) as it grows.
 */
export function WidgetMarkdown({
  streaming = false,
  children,
}: {
  streaming?: boolean;
  children: string;
}) {
  return (
    <Streamdown
      mode={streaming ? "streaming" : "static"}
      isAnimating={streaming}
      className="space-y-2"
    >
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
 * Markdown. An agent reply still being written (`streaming`) shows as the
 * typing bubble until its first words arrive; it renders in the same place
 * (and under the same key) as the saved message that replaces it.
 */
export function WidgetConversationMessage({
  message,
  isGreeting,
  identity,
  streaming = false,
}: {
  message: ConversationMessage;
  isGreeting: boolean;
  identity: WidgetIdentity;
  streaming?: boolean;
}) {
  switch (message.sender) {
    case "visitor":
      return <WidgetVisitorMessage>{message.body}</WidgetVisitorMessage>;
    case "agent":
      if (streaming && message.body.trim() === "") {
        return (
          <WidgetTypingIndicator
            name={
              identity.agentOn ? identity.agentName : identity.workspaceName
            }
            avatar={<WidgetAgentAvatar {...identity} />}
          />
        );
      }
      return (
        <WidgetAgentMessage {...identity}>
          {isGreeting ? (
            <WidgetPlainText>{message.body}</WidgetPlainText>
          ) : (
            <WidgetMarkdown streaming={streaming}>
              {message.body}
            </WidgetMarkdown>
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

/**
 * Someone on the business's side is typing (the owner, or the agent before
 * its first words): a reply bubble with three pulsing dots beside their
 * avatar, like a message about to arrive. The name is for screen readers.
 * Without an `avatar`, the owner's generated one.
 */
export function WidgetTypingIndicator({
  name,
  avatar,
}: {
  name: string;
  avatar?: ReactNode;
}) {
  return (
    <Message role="status" aria-live="polite">
      <MessageAvatar>{avatar ?? <OwnerAvatar name={name} />}</MessageAvatar>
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

function OwnerAvatar({ name }: { name: string }) {
  const avatar = useMemo(() => generatedAvatar(`owner:${name}`), [name]);
  return (
    <Avatar>
      <AvatarImage src={avatar} alt="" />
      <AvatarFallback />
    </Avatar>
  );
}
