"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ChevronDownIcon,
  CircleCheckIcon,
  FileTextIcon,
  HourglassIcon,
  Undo2Icon,
  UserRoundCheckIcon,
} from "lucide-react";
import { useState } from "react";
import { Streamdown } from "streamdown";

import { TypingDots } from "@/components/ui/typing-dots";
import { useAgent } from "@/components/inbox/agent-context";
import {
  AgentAvatar,
  OwnerAvatar,
  VisitorAvatar,
} from "@/components/inbox/avatars";
import { formatTime } from "@/components/inbox/format";
import type { Conversation, Message } from "@/components/inbox/model";
import { SourceViewerDialog } from "@/components/knowledge/source-viewer-dialog";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Message as MessageRow,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader,
} from "@/components/ui/message";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useArrivals } from "@/hooks/use-arrivals";
import { orpc } from "@/lib/orpc/client";
import type { StreamingReply } from "@/lib/realtime/streaming-replies";
import { unsavedReplies } from "@/lib/realtime/streaming-replies";

type ChatAuthor = "visitor" | "agent" | "owner";

/** A message, or an agent reply still being written (realtime). */
type ThreadMessage = Message & { streaming?: boolean };

type ThreadItem =
  | { type: "system"; message: Message }
  | { type: "group"; author: ChatAuthor; messages: ThreadMessage[] };

/** A streaming reply as the message it will become (same ID, same place). */
function streamingMessage(
  reply: StreamingReply,
  conversationId: string,
): ThreadMessage {
  return {
    id: reply.messageId,
    conversationId,
    sender: "agent",
    body: reply.text,
    createdAt: new Date(reply.startedAt),
    authorName: null,
    event: null,
    chunkCount: 0,
    streaming: true,
  };
}

/** Messages closer than this from the same author share one group. */
const GROUP_GAP_MS = 5 * 60_000;

function toThreadItems(messages: ThreadMessage[]): ThreadItem[] {
  const items: ThreadItem[] = [];
  for (const message of messages) {
    if (message.sender === "system") {
      items.push({ type: "system", message });
      continue;
    }
    const last = items.at(-1);
    const lastMessage = last?.type === "group" ? last.messages.at(-1) : null;
    if (
      last?.type === "group" &&
      last.author === message.sender &&
      lastMessage &&
      message.createdAt.getTime() - lastMessage.createdAt.getTime() <
        GROUP_GAP_MS
    ) {
      last.messages.push(message);
    } else {
      items.push({
        type: "group",
        author: message.sender,
        messages: [message],
      });
    }
  }
  return items;
}

/** System events from the owner's side; the visitor sees the stored text. */
function systemLine(message: Message, agentName: string) {
  switch (message.event) {
    case "waiting":
      return { icon: HourglassIcon, text: "Waiting for you to reply" };
    case "takeover":
      return { icon: UserRoundCheckIcon, text: "You took over" };
    case "closed":
      return { icon: CircleCheckIcon, text: "Conversation closed" };
    case "handback":
      return { icon: Undo2Icon, text: `Handed back to ${agentName}` };
    default:
      return { icon: null, text: message.body };
  }
}

function SystemLine({ message }: { message: Message }) {
  const agent = useAgent();
  const { icon: Icon, text } = systemLine(message, agent.name);
  return (
    <p className="px-6 py-1 text-center text-xs text-balance text-muted-foreground">
      {Icon && (
        <Icon aria-hidden className="mr-1.5 inline size-3.5 align-[-3px]" />
      )}
      {text}{" "}
      <time
        dateTime={message.createdAt.toISOString()}
        className="whitespace-nowrap"
      >
        · {formatTime(message.createdAt)}
      </time>
    </p>
  );
}

/** A reply still being written renders in streaming mode (unfinished Markdown completes as it grows). */
function Markdown({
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

const AUTHOR = {
  visitor: { align: "start", bubble: "muted" },
  agent: { align: "end", bubble: "agent" },
  owner: { align: "end", bubble: "strong" },
} as const;

function MessageBody({
  message,
  author,
  arrived,
}: {
  message: ThreadMessage;
  author: ChatAuthor;
  /** Arrived while the thread was open: fades in once. */
  arrived: boolean;
}) {
  const agent = useAgent();
  const { align, bubble } = AUTHOR[author];
  const thinking = message.streaming && message.body.trim() === "";
  return (
    <>
      <Bubble
        variant={bubble}
        align={align}
        role={thinking ? "status" : undefined}
        data-arrived={arrived || undefined}
      >
        <BubbleContent>
          {thinking ? (
            <>
              <TypingDots className="text-muted-foreground" />
              <span className="sr-only">{agent.name} is typing</span>
            </>
          ) : author === "visitor" ? (
            <p className="whitespace-pre-wrap">{message.body}</p>
          ) : (
            <Markdown streaming={message.streaming}>{message.body}</Markdown>
          )}
        </BubbleContent>
      </Bubble>
      {author === "agent" && message.chunkCount > 0 && (
        <UsedSources
          conversationId={message.conversationId}
          messageId={message.id}
          count={message.chunkCount}
        />
      )}
    </>
  );
}

/**
 * Under an agent answer: the knowledge sources it was grounded in, by name,
 * always visible. Opening shows the excerpts (chunks) it used.
 */
function UsedSources({
  conversationId,
  messageId,
  count,
}: {
  conversationId: string;
  messageId: string;
  count: number;
}) {
  const [open, setOpen] = useState(false);
  // The source open in the viewer.
  const [viewing, setViewing] = useState<{ id: string; title: string } | null>(
    null,
  );
  const { data, isPending, isError, refetch } = useQuery({
    ...orpc.dashboard.conversations.messageChunks.queryOptions({
      input: { id: conversationId, messageId },
    }),
    staleTime: Infinity,
    retry: 1,
  });
  // Each source once, in the order the answer used them.
  const sources = data
    ? [
        ...new Map(
          data.chunks.map((chunk) => [
            chunk.sourceId,
            { id: chunk.sourceId, title: chunk.sourceTitle },
          ]),
        ).values(),
      ]
    : [];
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="flex w-full max-w-[80%] flex-col items-end gap-1.5"
    >
      <div className="flex max-w-full flex-wrap items-center justify-end gap-1.5 text-xs text-muted-foreground">
        {isPending ? (
          <span className="flex items-center gap-1.5">
            <Spinner />
            Loading sources…
          </span>
        ) : isError ? (
          <span>
            Couldn&apos;t load the sources.{" "}
            <Button variant="link" size="inline" onClick={() => refetch()}>
              Try again
            </Button>
          </span>
        ) : sources.length === 0 ? (
          <span>
            {count === 1 ? "1 source" : `${count} sources`}, no longer in the
            knowledge base
          </span>
        ) : (
          <>
            <span>Sources</span>
            {sources.map((source) => (
              <Tooltip key={source.id}>
                <TooltipTrigger
                  render={
                    <Badge
                      variant="accent-outline"
                      className="max-w-56 font-normal"
                      render={
                        <button
                          type="button"
                          aria-label={`Open ${source.title}`}
                          onClick={() => setViewing(source)}
                        />
                      }
                    />
                  }
                >
                  <FileTextIcon data-icon="inline-start" aria-hidden />
                  <span className="truncate">{source.title}</span>
                </TooltipTrigger>
                <TooltipContent>Open the whole source</TooltipContent>
              </Tooltip>
            ))}
            <CollapsibleTrigger
              render={
                <Button
                  variant="ghost"
                  size="xs"
                  className="-my-1 text-muted-foreground"
                />
              }
            >
              {open ? "Hide excerpts" : "Show excerpts"}
              <ChevronDownIcon
                data-icon="inline-end"
                className="transition-transform group-aria-expanded/button:rotate-180 motion-reduce:transition-none"
              />
            </CollapsibleTrigger>
          </>
        )}
      </div>
      <SourceViewerDialog
        sourceId={viewing?.id ?? null}
        title={viewing?.title}
        usedChunkIds={data?.chunks.map((chunk) => chunk.id)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setViewing(null);
        }}
      />
      <CollapsibleContent className="w-full">
        {data && (
          <ul
            aria-label="Knowledge used for this answer"
            className="flex flex-col divide-y rounded-lg border text-xs"
          >
            {data.chunks.map((chunk) => (
              <li key={chunk.id} className="flex flex-col gap-1 px-3 py-2.5">
                <span className="flex min-w-0 items-baseline gap-1.5">
                  <span className="truncate font-medium">
                    {chunk.sourceTitle}
                  </span>
                  <span className="shrink-0 text-muted-foreground">
                    · part {chunk.ordinal + 1}
                  </span>
                </span>
                <p className="max-h-40 overflow-y-auto leading-relaxed whitespace-pre-wrap text-muted-foreground">
                  {chunk.text}
                </p>
              </li>
            ))}
            {data.missing > 0 && (
              <li className="px-3 py-2.5 text-muted-foreground">
                {data.missing} no longer in the knowledge base
              </li>
            )}
          </ul>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function MessageGroupRow({
  item,
  conversation,
  arrived,
}: {
  item: Extract<ThreadItem, { type: "group" }>;
  conversation: Conversation;
  arrived: (id: string) => boolean;
}) {
  const agent = useAgent();
  const { align } = AUTHOR[item.author];
  const last = item.messages.at(-1)!;
  const name =
    item.author === "visitor"
      ? conversation.visitor.label
      : item.author === "agent"
        ? agent.name
        : "You";
  return (
    <MessageRow align={align}>
      <MessageAvatar>
        {item.author === "visitor" ? (
          <VisitorAvatar visitor={conversation.visitor} />
        ) : item.author === "agent" ? (
          <AgentAvatar />
        ) : (
          <OwnerAvatar />
        )}
      </MessageAvatar>
      <MessageContent>
        <MessageHeader>{name}</MessageHeader>
        {item.messages.map((message) => (
          <MessageBody
            key={message.id}
            message={message}
            author={item.author}
            arrived={arrived(message.id)}
          />
        ))}
        <MessageFooter>
          <time dateTime={last.createdAt.toISOString()}>
            {formatTime(last.createdAt)}
          </time>
        </MessageFooter>
      </MessageContent>
    </MessageRow>
  );
}

function TypingIndicator({ conversation }: { conversation: Conversation }) {
  return (
    <MessageRow align="start">
      <MessageAvatar>
        <VisitorAvatar visitor={conversation.visitor} />
      </MessageAvatar>
      <MessageContent>
        <Bubble variant="muted">
          <BubbleContent>
            <TypingDots className="text-muted-foreground" />
            <span className="sr-only">
              {conversation.visitor.label} is typing
            </span>
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </MessageRow>
  );
}

/** While the history loads: two bubbles' worth of placeholder. */
function ThreadSkeleton() {
  return (
    <div
      className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6"
      aria-busy="true"
      aria-label="Loading messages"
    >
      <div className="flex items-end gap-2">
        <Skeleton className="size-8 rounded-full" />
        <Skeleton className="h-12 w-2/3 max-w-sm rounded-xl" />
      </div>
      <div className="flex items-end justify-end gap-2">
        <Skeleton className="h-10 w-1/2 max-w-xs rounded-xl" />
        <Skeleton className="size-8 rounded-full" />
      </div>
    </div>
  );
}

/** The messages of a conversation: grouped by author, with system lines between. */
export function ConversationThread({
  conversation,
}: {
  conversation: Conversation;
}) {
  // Messages already there when the thread opens (or finishes loading) stay
  // still; ones that arrive while it's open fade in.
  const ids = [
    ...(conversation.messages ?? []).map((message) => message.id),
    ...(conversation.replies ?? []).map((reply) => reply.messageId),
  ];
  const arrived = useArrivals(
    ids,
    `${conversation.id}:${conversation.messages ? "loaded" : "loading"}`,
  );
  if (!conversation.messages) return <ThreadSkeleton />;
  // Replies being written join the agent's group; the saved message takes
  // over the same key and place, so the bubble doesn't flicker or repeat.
  // Only while the agent has the conversation (a Takeover leaves no ghost).
  const replies =
    conversation.state === "agent"
      ? unsavedReplies(conversation.replies ?? [], conversation.messages)
      : [];
  const items = toThreadItems([
    ...conversation.messages,
    ...replies.map((reply) => streamingMessage(reply, conversation.id)),
  ]);
  return (
    <MessageGroup
      role="log"
      aria-label={`Messages with ${conversation.visitor.label}`}
      className="mx-auto w-full max-w-3xl gap-4 px-4 py-6"
    >
      {items.map((item) =>
        item.type === "system" ? (
          <SystemLine key={item.message.id} message={item.message} />
        ) : (
          <MessageGroupRow
            key={item.messages[0]!.id}
            item={item}
            conversation={conversation}
            arrived={arrived}
          />
        ),
      )}
      {conversation.typing && <TypingIndicator conversation={conversation} />}
    </MessageGroup>
  );
}
