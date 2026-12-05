"use client";

import {
  CircleCheckIcon,
  HourglassIcon,
  UserRoundCheckIcon,
} from "lucide-react";
import { Streamdown } from "streamdown";

import { useAgent } from "@/components/inbox/agent-context";
import {
  AgentAvatar,
  OwnerAvatar,
  VisitorAvatar,
} from "@/components/inbox/avatars";
import { formatTime } from "@/components/inbox/format";
import type { Conversation, Message } from "@/components/inbox/model";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import {
  Message as MessageRow,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader,
} from "@/components/ui/message";
import { Skeleton } from "@/components/ui/skeleton";

type ChatAuthor = "visitor" | "agent" | "owner";

type ThreadItem =
  | { type: "system"; message: Message }
  | { type: "group"; author: ChatAuthor; messages: Message[] };

/** Messages closer than this from the same author share one group. */
const GROUP_GAP_MS = 5 * 60_000;

function toThreadItems(messages: Message[]): ThreadItem[] {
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
function systemLine(message: Message) {
  switch (message.event) {
    case "waiting":
      return { icon: HourglassIcon, text: "Waiting for you to reply" };
    case "takeover":
      return { icon: UserRoundCheckIcon, text: "You took over" };
    case "closed":
      return { icon: CircleCheckIcon, text: "Conversation closed" };
    default:
      return { icon: null, text: message.body };
  }
}

function SystemLine({ message }: { message: Message }) {
  const { icon: Icon, text } = systemLine(message);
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

function Markdown({ children }: { children: string }) {
  return (
    <Streamdown mode="static" className="space-y-2">
      {children}
    </Streamdown>
  );
}

const AUTHOR = {
  visitor: { align: "start", bubble: "muted" },
  agent: { align: "end", bubble: "outline-card" },
  owner: { align: "end", bubble: "strong" },
} as const;

function MessageBody({
  message,
  author,
}: {
  message: Message;
  author: ChatAuthor;
}) {
  const { align, bubble } = AUTHOR[author];
  return (
    <Bubble variant={bubble} align={align}>
      <BubbleContent>
        {author === "visitor" ? (
          <p className="whitespace-pre-wrap">{message.body}</p>
        ) : (
          <Markdown>{message.body}</Markdown>
        )}
      </BubbleContent>
    </Bubble>
  );
}

function MessageGroupRow({
  item,
  conversation,
}: {
  item: Extract<ThreadItem, { type: "group" }>;
  conversation: Conversation;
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
            <span className="flex h-5 items-center gap-1" aria-hidden>
              {[0, 160, 320].map((delay) => (
                <span
                  key={delay}
                  className="size-1.5 animate-bounce rounded-full bg-muted-foreground motion-reduce:animate-none"
                  style={{ animationDelay: `${delay}ms` }}
                />
              ))}
            </span>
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
  if (!conversation.messages) return <ThreadSkeleton />;
  const items = toThreadItems(conversation.messages);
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
          />
        ),
      )}
      {conversation.typing && <TypingIndicator conversation={conversation} />}
    </MessageGroup>
  );
}
