"use client";

import { KNOWLEDGE_LIMITS } from "@marshal-desk/contract";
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
import { Spinner } from "@/components/ui/spinner";

export type TextSourceValues = { title: string; text: string };

type TextSourceDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Set when editing an existing text source. */
  initial?: TextSourceValues;
  /** Resolves once saved (the dialog closes); rejects with the message to show. */
  onSubmit: (values: TextSourceValues) => Promise<void>;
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
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const editing = Boolean(initial);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const next = {
      title: title.trim() ? undefined : "Give this source a title.",
      text: text.trim()
        ? undefined
        : "Add the text your agent can answer from.",
    };
    setErrors(next);
    if (next.title || next.text) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSubmit({ title: title.trim(), text });
      onOpenChange(false);
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "Couldn't save. Try again.",
      );
    } finally {
      setSaving(false);
    }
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
                maxLength={KNOWLEDGE_LIMITS.textTitle}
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
                  maxLength={KNOWLEDGE_LIMITS.textChars}
                  className="max-h-72 min-h-40"
                  onChange={(event) => setText(event.target.value)}
                  {...describedBy(textId, errors.text, { hint: true })}
                />
                <InputGroupAddon align="block-end">
                  <InputGroupText className="ml-auto tabular-nums">
                    {text.length.toLocaleString("en")}/
                    {KNOWLEDGE_LIMITS.textChars.toLocaleString("en")}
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
          {saveError && <FieldError role="alert">{saveError}</FieldError>}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={saving}>
              {editing ? "Save source" : "Add source"}
              {saving && <Spinner data-icon="inline-end" />}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
