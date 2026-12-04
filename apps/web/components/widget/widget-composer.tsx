"use client";

import { MESSAGE_MAX_LENGTH } from "@marshal-desk/shared";
import { SendHorizontalIcon } from "lucide-react";
import { useId, useState, type KeyboardEvent, type Ref } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** The counter appears from here (as in the inbox composer). */
const COUNTER_FROM = 3600;

type WidgetComposerProps = {
  /** Resolves when the message is sent; rejecting keeps the text. */
  onSend: (body: string) => Promise<unknown>;
  disabled?: boolean;
  placeholder?: string;
  textareaRef?: Ref<HTMLTextAreaElement>;
  /** The visitor typed (a keystroke that leaves text in the box). */
  onTyping?: () => void;
  /** The visitor stopped: the box was emptied, sent or left. */
  onStopTyping?: () => void;
};

/** The visitor's message box: Enter sends, Shift+Enter starts a new line. */
export function WidgetComposer({
  onSend,
  disabled = false,
  placeholder = "Write a message…",
  textareaRef,
  onTyping,
  onStopTyping,
}: WidgetComposerProps) {
  const counterId = useId();
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const length = value.length;
  const tooLong = length > MESSAGE_MAX_LENGTH;
  const canSend = !disabled && !sending && !tooLong && value.trim() !== "";

  const send = async () => {
    if (!canSend) return;
    const body = value;
    onStopTyping?.();
    setSending(true);
    setValue("");
    try {
      await onSend(body);
    } catch {
      setValue((current) => (current === "" ? body : current));
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <form
      className="flex items-end gap-2 rounded-3xl border bg-background py-1 pr-1 pl-4 focus-within:border-widget/60"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <textarea
        ref={textareaRef}
        aria-label="Message"
        aria-describedby={length >= COUNTER_FROM ? counterId : undefined}
        aria-invalid={tooLong || undefined}
        rows={1}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => {
          setValue(event.target.value);
          if (event.target.value.trim() === "") onStopTyping?.();
          else onTyping?.();
        }}
        onBlur={onStopTyping}
        onKeyDown={onKeyDown}
        // 16 px on phones so iOS doesn't zoom into the field.
        className="field-sizing-content max-h-32 min-h-9 flex-1 resize-none self-center bg-transparent py-2 text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed sm:text-sm"
      />
      {length >= COUNTER_FROM && (
        <span
          id={counterId}
          className={cn(
            "self-center text-xs tabular-nums text-muted-foreground",
            tooLong && "text-destructive",
          )}
        >
          {(MESSAGE_MAX_LENGTH - length).toLocaleString("en")}
        </span>
      )}
      <Button
        type="submit"
        variant="widget"
        size="icon"
        disabled={!canSend}
        aria-label="Send"
      >
        <SendHorizontalIcon />
      </Button>
    </form>
  );
}
