"use client";

import {
  ArrowUpIcon,
  ImagePlusIcon,
  InfoIcon,
  LockIcon,
  XIcon,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { useAgent } from "@/components/inbox/agent-context";
import { formatBytes } from "@/components/inbox/format";
import { useIsMac } from "@/components/inbox/hooks";
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  MESSAGE_MAX_LENGTH,
  type Attachment,
  type Conversation,
} from "@/components/inbox/mock-data";
import type { ReplyInput } from "@/components/inbox/use-inbox";
import { Badge } from "@/components/ui/badge";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/** The character counter appears from here on. */
const COUNTER_FROM = MESSAGE_MAX_LENGTH - 400;

type PendingImage = Attachment & { size: number };

/**
 * Reply box. Cmd/Ctrl+Enter sends; in Agent or Waiting, sending is the
 * takeover (Agent says so here, Waiting in its notice). Keyed by conversation, so a draft never leaks between them.
 */
export function ReplyComposer({
  conversation,
  onSend,
  notice,
}: {
  conversation: Conversation;
  onSend: (reply: ReplyInput) => void;
  /** Shown above the reply box: why this conversation needs the owner. */
  notice?: ReactNode;
}) {
  const id = useId();
  const agent = useAgent();
  const isMac = useIsMac();
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [image, setImage] = useState<PendingImage | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  // Object URLs of images still in the composer; sent ones live on in the thread.
  const pendingUrl = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (pendingUrl.current) URL.revokeObjectURL(pendingUrl.current);
    },
    [],
  );

  const closed = conversation.state === "closed";
  const tooLong = text.length > MESSAGE_MAX_LENGTH;
  const canSend = !closed && !tooLong && (text.trim().length > 0 || !!image);
  // In Waiting the notice already says that replying takes over.
  const takesOver = conversation.state === "agent";
  const visitor = conversation.visitor.label;

  if (closed) {
    return (
      <div className="flex items-center justify-center gap-2 border-t px-4 py-4 text-sm text-muted-foreground">
        <LockIcon aria-hidden className="size-4" />
        This conversation is closed. If the visitor writes again, it starts a
        new one.
      </div>
    );
  }

  function clearImage() {
    if (pendingUrl.current) URL.revokeObjectURL(pendingUrl.current);
    pendingUrl.current = null;
    setImage(null);
  }

  function pickImage(file: File | undefined) {
    if (!file) return;
    if (!(ATTACHMENT_TYPES as readonly string[]).includes(file.type)) {
      setImageError("Attach a PNG, JPEG, GIF or WebP image.");
      return;
    }
    if (file.size > ATTACHMENT_MAX_BYTES) {
      setImageError("Images can be up to 10 MB.");
      return;
    }
    clearImage();
    setImageError(null);
    const url = URL.createObjectURL(file);
    pendingUrl.current = url;
    const probe = new Image();
    probe.onload = () =>
      setImage((current) =>
        current?.url === url
          ? {
              ...current,
              width: probe.naturalWidth,
              height: probe.naturalHeight,
            }
          : current,
      );
    probe.src = url;
    setImage({
      id: crypto.randomUUID(),
      name: file.name,
      url,
      width: 480,
      height: 360,
      size: file.size,
    });
  }

  function send(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) return;
    const attachment = image
      ? {
          id: image.id,
          name: image.name,
          url: image.url,
          width: image.width,
          height: image.height,
        }
      : null;
    // The sent image keeps its object URL; only drafts are revoked.
    pendingUrl.current = null;
    onSend({ text: text.trim(), attachment });
    setText("");
    setImage(null);
    setImageError(null);
    textarea.current?.focus();
  }

  const hintId = `${id}-hint`;
  const counterId = `${id}-counter`;
  const errorId = `${id}-error`;
  const describedBy = [
    takesOver && hintId,
    text.length >= COUNTER_FROM && counterId,
    imageError && errorId,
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
        {image && (
          <InputGroupAddon align="block-start">
            <Badge
              variant="secondary"
              className="h-7 max-w-full gap-2 pr-1 pl-1"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={image.url}
                alt=""
                className="size-5 rounded-sm object-cover"
              />
              <span className="truncate">{image.name}</span>
              <span className="text-muted-foreground">
                {formatBytes(image.size)}
              </span>
              <InputGroupButton
                size="icon-xs"
                aria-label={`Remove ${image.name}`}
                onClick={clearImage}
              >
                <XIcon />
              </InputGroupButton>
            </Badge>
          </InputGroupAddon>
        )}
        <InputGroupTextarea
          ref={textarea}
          aria-label={`Reply to ${visitor}`}
          aria-invalid={tooLong || undefined}
          aria-describedby={describedBy || undefined}
          placeholder={`Reply to ${visitor}…`}
          value={text}
          rows={2}
          className="max-h-48 min-h-16"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              send();
            }
          }}
        />
        <InputGroupAddon align="block-end">
          <input
            ref={fileInput}
            type="file"
            accept={ATTACHMENT_TYPES.join(",")}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(event) => {
              pickImage(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <Tooltip>
            <TooltipTrigger
              render={
                <InputGroupButton
                  size="icon-sm"
                  aria-label="Attach an image"
                  onClick={() => fileInput.current?.click()}
                />
              }
            >
              <ImagePlusIcon />
            </TooltipTrigger>
            <TooltipContent>PNG, JPEG, GIF or WebP, up to 10 MB</TooltipContent>
          </Tooltip>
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
            <ArrowUpIcon data-icon="inline-end" />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      {tooLong && (
        <p className="text-xs text-destructive" role="alert">
          Messages can be up to {MESSAGE_MAX_LENGTH.toLocaleString("en")}{" "}
          characters.
        </p>
      )}
      {imageError && (
        <p id={errorId} className="text-xs text-destructive" role="alert">
          {imageError}
        </p>
      )}
    </form>
  );
}
