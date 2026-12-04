"use client";

import {
  ArrowLeftRightIcon,
  BookOpenIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  HandIcon,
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
import {
  type AgentMessage,
  type Attachment,
  type Conversation,
  type Message,
  type SystemMessage,
} from "@/components/inbox/mock-data";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Message as MessageRow,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader,
} from "@/components/ui/message";

type ChatMessage = Exclude<Message, SystemMessage>;

type ThreadItem =
  | { type: "system"; message: SystemMessage }
  | { type: "group"; author: ChatMessage["author"]; messages: ChatMessage[] };

/** Messages closer than this from the same author share one group. */
const GROUP_GAP_MS = 5 * 60_000;

function toThreadItems(messages: Message[]): ThreadItem[] {
  const items: ThreadItem[] = [];
  for (const message of messages) {
    if (message.author === "system") {
      items.push({ type: "system", message });
      continue;
    }
    const last = items.at(-1);
    const lastMessage = last?.type === "group" ? last.messages.at(-1) : null;
    if (
      last?.type === "group" &&
      last.author === message.author &&
      lastMessage &&
      message.createdAt.getTime() - lastMessage.createdAt.getTime() <
        GROUP_GAP_MS
    ) {
      last.messages.push(message);
    } else {
      items.push({
        type: "group",
        author: message.author,
        messages: [message],
      });
    }
  }
  return items;
}

function systemLine(event: SystemMessage["event"], agentName: string) {
  switch (event.type) {
    case "handoff":
      return {
        icon: HandIcon,
        text:
          event.reason === "visitor_asked"
            ? `The visitor asked for a person. ${agentName} handed this conversation to you`
            : `${agentName} couldn't answer and handed this conversation to you`,
      };
    case "takeover":
      return { icon: UserRoundCheckIcon, text: "You took over" };
    case "hand_back":
      return {
        icon: ArrowLeftRightIcon,
        text: `Handed back to ${agentName}`,
      };
    case "closed":
      return {
        icon: CircleCheckIcon,
        text:
          event.by === "owner"
            ? "You closed this conversation"
            : "Closed after 24 hours without messages",
      };
  }
}

function SystemLine({ message }: { message: SystemMessage }) {
  const agent = useAgent();
  const { icon: Icon, text } = systemLine(message.event, agent.name);
  return (
    <p className="px-6 py-1 text-center text-xs text-balance text-muted-foreground">
      <Icon aria-hidden className="mr-1.5 inline size-3.5 align-[-3px]" />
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

function AttachmentBubble({
  attachment,
  align,
}: {
  attachment: Attachment;
  align: "start" | "end";
}) {
  return (
    <Dialog>
      <Bubble variant="attachment" align={align}>
        <BubbleContent
          render={
            <DialogTrigger aria-label={`Open image ${attachment.name}`} />
          }
        >
          {/* Data and object URLs: next/image adds nothing here. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={attachment.url}
            alt=""
            width={attachment.width}
            height={attachment.height}
            className="block h-auto max-h-48 w-full object-cover"
          />
        </BubbleContent>
      </Bubble>
      <DialogContent className="sm:max-w-2xl">
        <DialogTitle>{attachment.name}</DialogTitle>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={attachment.url}
          alt={attachment.name}
          width={attachment.width}
          height={attachment.height}
          className="h-auto max-h-[70vh] w-full rounded-lg object-contain"
        />
      </DialogContent>
    </Dialog>
  );
}

function Sources({ message }: { message: AgentMessage }) {
  const sources = message.sources ?? [];
  if (!sources.length) return null;
  return (
    <Collapsible className="flex flex-col items-end gap-1.5">
      <CollapsibleTrigger
        render={
          <Button variant="ghost" size="xs" className="text-muted-foreground" />
        }
      >
        <BookOpenIcon data-icon="inline-start" />
        {sources.length === 1 ? "1 source" : `${sources.length} sources`}
        <ChevronDownIcon
          data-icon="inline-end"
          className="transition-transform group-data-panel-open/button:rotate-180 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="max-w-sm">
        <ul className="flex flex-col gap-2 border-l-2 py-0.5 pl-3 text-xs">
          {sources.map((source) => (
            <li key={source.id} className="flex flex-col gap-0.5">
              <span className="font-medium">{source.sourceTitle}</span>
              <span className="text-muted-foreground">{source.excerpt}</span>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

const AUTHOR = {
  visitor: { align: "start", bubble: "muted" },
  agent: { align: "end", bubble: "outline-card" },
  owner: { align: "end", bubble: "strong" },
} as const;

function MessageBody({ message }: { message: ChatMessage }) {
  const { align, bubble } = AUTHOR[message.author];
  const attachments =
    "attachments" in message ? (message.attachments ?? []) : [];
  return (
    <>
      {attachments.map((attachment) => (
        <AttachmentBubble
          key={attachment.id}
          attachment={attachment}
          align={align}
        />
      ))}
      {message.text && (
        <Bubble variant={bubble} align={align}>
          <BubbleContent>
            {message.author === "visitor" ? (
              <p className="whitespace-pre-wrap">{message.text}</p>
            ) : (
              <Markdown>{message.text}</Markdown>
            )}
          </BubbleContent>
        </Bubble>
      )}
      {message.author === "agent" && message.kind === "decline" && (
        <Badge variant="outline" title="The visitor's message was off-topic">
          Declined: off-topic
        </Badge>
      )}
      {message.author === "agent" && <Sources message={message} />}
    </>
  );
}

function MessageGroupRow({
  item,
  visitorLabel,
  conversation,
}: {
  item: Extract<ThreadItem, { type: "group" }>;
  visitorLabel: string;
  conversation: Conversation;
}) {
  const agent = useAgent();
  const { align } = AUTHOR[item.author];
  const last = item.messages.at(-1)!;
  const name =
    item.author === "visitor"
      ? visitorLabel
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
          <MessageBody key={message.id} message={message} />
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

/** The messages of a conversation: grouped by author, with system lines between. */
export function ConversationThread({
  conversation,
}: {
  conversation: Conversation;
}) {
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
            key={item.messages[0].id}
            item={item}
            visitorLabel={conversation.visitor.label}
            conversation={conversation}
          />
        ),
      )}
      {conversation.typing && <TypingIndicator conversation={conversation} />}
    </MessageGroup>
  );
}
