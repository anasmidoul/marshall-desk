"use client";

import { MESSAGE_MAX_LENGTH } from "@marshal-desk/shared";
import { ArrowUpIcon, InfoIcon, LockIcon } from "lucide-react";
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { useAgent } from "@/components/inbox/agent-context";
import { useIsMac } from "@/components/inbox/hooks";
import type { Conversation } from "@/components/inbox/model";
import type { OwnerTyping } from "@/components/inbox/use-conversation-room";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";

/** The character counter appears from here on. */
const COUNTER_FROM = MESSAGE_MAX_LENGTH - 400;

/**
 * Reply box. Cmd/Ctrl+Enter sends; in Agent or Waiting, sending is the
 * takeover (Agent says so here, Waiting in its notice). Keyed by
 * conversation, so a draft never leaks between them. The draft stays when a
 * send fails. Attachments come later (not in v1's first inbox).
 */
export function ReplyComposer({
  conversation,
  onSend,
  notice,
  typing,
}: {
  conversation: Conversation;
  /** Tells the visitor the owner is typing (the conversation room). */
  typing?: OwnerTyping;
  /** Resolves once the reply is saved; rejects when it isn't. */
  onSend: (body: string) => Promise<void>;
  /** Shown above the reply box: why this conversation needs the owner, or what went wrong. */
  notice?: ReactNode;
}) {
  const id = useId();
  const agent = useAgent();
  const isMac = useIsMac();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const closed = conversation.state === "closed";
  const tooLong = text.length > MESSAGE_MAX_LENGTH;
  const canSend = !closed && !tooLong && !sending && text.trim().length > 0;
  // In Waiting the notice already says that replying takes over.
  const takesOver = conversation.state === "agent";
  const visitor = conversation.visitor.label;

  if (closed) {
    return (
      <div className="flex flex-col gap-2 border-t px-4 py-4">
        {notice}
        <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <LockIcon aria-hidden className="size-4" />
          This conversation is closed. If the visitor writes again, it starts a
          new one.
        </p>
      </div>
    );
  }

  async function send(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) return;
    const sent = text;
    typing?.stop();
    setSending(true);
    try {
      await onSend(sent.trim());
      // Keep only what was typed after the sent text while the send was in
      // flight, so sending again doesn't repeat it.
      setText((current) =>
        current === sent
          ? ""
          : current.startsWith(sent)
            ? current.slice(sent.length).trimStart()
            : current,
      );
    } catch {
      // The view shows why; the draft stays for another try.
    } finally {
      setSending(false);
      textarea.current?.focus();
    }
  }

  const hintId = `${id}-hint`;
  const counterId = `${id}-counter`;
  const describedBy = [
    takesOver && hintId,
    text.length >= COUNTER_FROM && counterId,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <form onSubmit={send} className="flex flex-col gap-2 border-t p-3 md:p-4">
      {notice}
      {takesOver && (
        <p
          id={hintId}
          className="flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          <InfoIcon aria-hidden className="size-3.5 shrink-0" />
          Sending takes over from {agent.name}.
        </p>
      )}
      <InputGroup variant="composer">
        <InputGroupTextarea
          ref={textarea}
          aria-label={`Reply to ${visitor}`}
          aria-invalid={tooLong || undefined}
          aria-describedby={describedBy || undefined}
          placeholder={`Reply to ${visitor}…`}
          value={text}
          rows={2}
          className="max-h-48 min-h-16"
          onChange={(event) => {
            setText(event.target.value);
            if (event.target.value.trim()) typing?.keystroke();
            else typing?.stop();
          }}
          onBlur={() => typing?.stop()}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <InputGroupAddon align="block-end">
          {text.length >= COUNTER_FROM && (
            <span
              id={counterId}
              className={
                tooLong
                  ? "text-xs text-destructive tabular-nums"
                  : "text-xs tabular-nums"
              }
              aria-live="polite"
            >
              {text.length.toLocaleString("en")} /{" "}
              {MESSAGE_MAX_LENGTH.toLocaleString("en")}
            </span>
          )}
          <KbdGroup className="ml-auto hidden sm:inline-flex">
            <Kbd>{isMac ? "⌘" : "Ctrl"}</Kbd>
            <Kbd>Enter</Kbd>
          </KbdGroup>
          <InputGroupButton
            type="submit"
            variant="default"
            size="sm"
            className="max-sm:ml-auto"
            disabled={!canSend}
          >
            Send
            {sending ? (
              <Spinner data-icon="inline-end" />
            ) : (
              <ArrowUpIcon data-icon="inline-end" />
            )}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      {tooLong && (
        <p className="text-xs text-destructive" role="alert">
          Messages can be up to {MESSAGE_MAX_LENGTH.toLocaleString("en")}{" "}
          characters.
        </p>
      )}
    </form>
  );
}
