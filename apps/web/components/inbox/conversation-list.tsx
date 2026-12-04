"use client";

import { ImageIcon } from "lucide-react";
import type { KeyboardEvent } from "react";

import { useAgent } from "@/components/inbox/agent-context";
import { VisitorAvatar } from "@/components/inbox/avatars";
import {
  STATE_LABELS,
  formatPreview,
  formatRelative,
} from "@/components/inbox/format";
import {
  type Conversation,
  type ConversationState,
} from "@/components/inbox/mock-data";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export const STATE_BADGE_VARIANT = {
  waiting: "default",
  agent: "secondary",
  human: "accent-outline",
  closed: "muted",
} as const satisfies Record<ConversationState, string>;

function Preview({ conversation }: { conversation: Conversation }) {
  const agent = useAgent();
  if (conversation.typing) {
    return <span className="text-foreground">Visitor is typing…</span>;
  }
  const last = conversation.messages.findLast((m) => m.author !== "system");
  if (!last) return null;
  const prefix =
    last.author === "owner"
      ? "You: "
      : last.author === "agent"
        ? `${agent.name}: `
        : "";
  const hasImage = "attachments" in last && !!last.attachments?.length;
  return (
    <>
      {prefix}
      {hasImage && (
        <ImageIcon
          aria-label="Image"
          className="mr-1 inline size-3.5 align-[-2px]"
        />
      )}
      {formatPreview(last.text) || (hasImage ? "Image" : "")}
    </>
  );
}

function ConversationRow({
  conversation,
  selected,
  focusable,
  now,
  onSelect,
}: {
  conversation: Conversation;
  selected: boolean;
  focusable: boolean;
  now: Date;
  onSelect: (id: string) => void;
}) {
  return (
    <div
      role="option"
      id={`conversation-option-${conversation.id}`}
      data-id={conversation.id}
      aria-selected={selected}
      tabIndex={focusable ? 0 : -1}
      className="flex w-full cursor-default items-center gap-3 rounded-lg px-3 py-3 text-left text-sm transition-colors outline-none select-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 aria-selected:bg-primary-soft"
      onClick={() => onSelect(conversation.id)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect(conversation.id);
        }
      }}
    >
      <VisitorAvatar visitor={conversation.visitor} size="lg" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "truncate",
              conversation.unread ? "font-semibold" : "font-medium",
            )}
          >
            {conversation.visitor.label}
          </span>
          {conversation.unread && (
            <span className="size-2 shrink-0 rounded-full bg-primary">
              <span className="sr-only">Unread</span>
            </span>
          )}
          <time
            dateTime={conversation.lastActivityAt.toISOString()}
            className="ml-auto shrink-0 text-xs text-muted-foreground"
          >
            {formatRelative(conversation.lastActivityAt, now)}
          </time>
        </div>
        <div className="flex items-center gap-2">
          <p
            className={cn(
              "min-w-0 flex-1 truncate text-xs",
              conversation.unread ? "text-foreground" : "text-muted-foreground",
            )}
          >
            <Preview conversation={conversation} />
          </p>
          <Badge variant={STATE_BADGE_VARIANT[conversation.state]}>
            {STATE_LABELS[conversation.state]}
          </Badge>
        </div>
      </div>
    </div>
  );
}

/**
 * The conversation list as a listbox. Tab reaches the selected row (or the
 * first one); arrow keys, Home and End move between rows. With
 * `selectOnFocus` (list beside the thread) moving also opens the row.
 */
export function ConversationList({
  conversations,
  selectedId,
  selectOnFocus,
  now,
  onSelect,
  label,
}: {
  conversations: Conversation[];
  selectedId: string | null;
  selectOnFocus: boolean;
  now: Date;
  onSelect: (id: string) => void;
  label: string;
}) {
  const focusableId = conversations.some((c) => c.id === selectedId)
    ? selectedId
    : conversations[0]?.id;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const options = [
      ...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]'),
    ];
    const current = options.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? options.length - 1
          : Math.min(
              options.length - 1,
              Math.max(0, current + (event.key === "ArrowDown" ? 1 : -1)),
            );
    const target = options[next];
    if (!target) return;
    event.preventDefault();
    target.focus();
    if (selectOnFocus && target.dataset.id) onSelect(target.dataset.id);
  }

  return (
    <div
      role="listbox"
      aria-label={label}
      className="flex flex-col gap-1 p-2"
      onKeyDown={onKeyDown}
    >
      {conversations.map((conversation) => (
        <ConversationRow
          key={conversation.id}
          conversation={conversation}
          selected={conversation.id === selectedId}
          focusable={conversation.id === focusableId}
          now={now}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
