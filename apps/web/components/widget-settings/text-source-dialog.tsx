"use client";

import { useId, useState, type FormEvent } from "react";

import { describedBy } from "@/components/auth/field-a11y";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupText,
  InputGroupTextarea,
} from "@/components/ui/input-group";

import { KNOWLEDGE_LIMITS } from "./mock-data";

export type TextSourceValues = { title: string; text: string };

type TextSourceDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Set when editing an existing text source. */
  initial?: TextSourceValues;
  onSubmit: (values: TextSourceValues) => void;
};

/** Add or edit a text source (title + text). Remounted per open by the caller. */
export function TextSourceDialog({
  open,
  onOpenChange,
  initial,
  onSubmit,
}: TextSourceDialogProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const textId = `${id}-text`;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [text, setText] = useState(initial?.text ?? "");
  const [errors, setErrors] = useState<{ title?: string; text?: string }>({});
  const editing = Boolean(initial);

  function submit(event: FormEvent) {
    event.preventDefault();
    const next = {
      title: title.trim() ? undefined : "Give this source a title.",
      text: text.trim()
        ? undefined
        : "Add the text your agent can answer from.",
    };
    setErrors(next);
    if (next.title || next.text) return;
    onSubmit({ title: title.trim(), text });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit text source" : "Add text source"}
            </DialogTitle>
            <DialogDescription>
              {editing
                ? "Saving processes the source again."
                : "Write or paste anything your agent should know, such as policies or opening hours."}
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field data-invalid={errors.title ? true : undefined}>
              <FieldLabel htmlFor={titleId}>Title</FieldLabel>
              <Input
                id={titleId}
                value={title}
                maxLength={KNOWLEDGE_LIMITS.textSourceTitle}
                autoComplete="off"
                placeholder="Opening hours"
                onChange={(event) => setTitle(event.target.value)}
                {...describedBy(titleId, errors.title)}
              />
              <FieldError id={`${titleId}-error`}>{errors.title}</FieldError>
            </Field>
            <Field data-invalid={errors.text ? true : undefined}>
              <FieldLabel htmlFor={textId}>Text</FieldLabel>
              <InputGroup>
                <InputGroupTextarea
                  id={textId}
                  value={text}
                  maxLength={KNOWLEDGE_LIMITS.textSourceChars}
                  className="max-h-72 min-h-40"
                  onChange={(event) => setText(event.target.value)}
                  {...describedBy(textId, errors.text, { hint: true })}
                />
                <InputGroupAddon align="block-end">
                  <InputGroupText className="ml-auto tabular-nums">
                    {text.length.toLocaleString("en")}/
                    {KNOWLEDGE_LIMITS.textSourceChars.toLocaleString("en")}
                  </InputGroupText>
                </InputGroupAddon>
              </InputGroup>
              {errors.text ? (
                <FieldError id={`${textId}-error`}>{errors.text}</FieldError>
              ) : (
                <FieldDescription id={`${textId}-hint`}>
                  Plain text or Markdown.
                </FieldDescription>
              )}
            </Field>
          </FieldGroup>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit">
              {editing ? "Save source" : "Add source"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
