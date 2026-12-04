"use client";

import type { ConversationMessage } from "@marshal-desk/shared";
import { useMemo } from "react";
import { Streamdown } from "streamdown";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
export function WidgetTypingIndicator({ name }: { name: string }) {
  return (
    <p className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
      <span className="flex h-4 items-center gap-1" aria-hidden>
        {[0, 160, 320].map((delay) => (
          <span
            key={delay}
            className="size-1.5 animate-bounce rounded-full bg-muted-foreground motion-reduce:animate-none"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </span>
      {name} is typing…
    </p>
  );
}
