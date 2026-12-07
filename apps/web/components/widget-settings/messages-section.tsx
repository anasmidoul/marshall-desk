"use client";

import {
  suggestedQuestionSchema,
  WIDGET_LIMITS,
  type SuggestedQuestionsData,
} from "@marshal-desk/contract";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CircleHelpIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  XIcon,
} from "lucide-react";
import { useId, useState } from "react";

import { describedBy } from "@/components/auth/field-a11y";
import { TooltipButton } from "@/components/dashboard/tooltip-button";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupText,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useChangedSinceMount } from "@/hooks/use-arrivals";
import { orpc } from "@/lib/orpc/client";

import { SettingsSection } from "./settings-section";

type MessagesSectionProps = {
  greeting: string;
  greetingError?: string;
  onGreetingChange: (greeting: string) => void;
  /** Questions are generated only from Ready sources. */
  hasReadySource: boolean;
};

/** What visitors see when they open the widget: the greeting and the suggested questions. */
export function MessagesSection({
  greeting,
  greetingError,
  onGreetingChange,
  hasReadySource,
}: MessagesSectionProps) {
  const id = useId();
  const greetingId = `${id}-greeting`;
  return (
    <SettingsSection
      title="Messages"
      titleId={`${id}-title`}
      description="What visitors see when they open the widget."
    >
      <FieldGroup variant="rows">
        <Field
          orientation="row"
          data-invalid={greetingError ? true : undefined}
        >
          <FieldContent>
            <FieldLabel htmlFor={greetingId}>Greeting</FieldLabel>
            <FieldDescription id={`${greetingId}-hint`}>
              The first message in every conversation. It&apos;s shown even
              while the agent is off.
            </FieldDescription>
          </FieldContent>
          <div className="flex min-w-0 flex-col gap-1.5">
            <InputGroup>
              <InputGroupTextarea
                id={greetingId}
                value={greeting}
                rows={3}
                maxLength={WIDGET_LIMITS.greeting}
                className="min-h-20"
                onChange={(event) => onGreetingChange(event.target.value)}
                {...describedBy(greetingId, greetingError, { hint: true })}
              />
              <InputGroupAddon align="block-end">
                <InputGroupText className="ml-auto text-xs tabular-nums">
                  {greeting.length}/{WIDGET_LIMITS.greeting}
                </InputGroupText>
              </InputGroupAddon>
            </InputGroup>
            {greetingError && (
              <FieldError id={`${greetingId}-error`}>
                {greetingError}
              </FieldError>
            )}
          </div>
        </Field>

        <SuggestedQuestionsField hasReadySource={hasReadySource} />
      </FieldGroup>
    </SettingsSection>
  );
}

/** The first problem with each draft question, or undefined when it can be saved. */
function draftErrors(draft: string[]) {
  return draft.map((question) => {
    const result = suggestedQuestionSchema.safeParse(question);
    return result.success ? undefined : result.error.issues[0]?.message;
  });
}

/**
 * The suggested questions: generated from the knowledge base (the first read
 * after a source changes writes them, which takes a moment), editable by
 * the owner, and regenerated on request.
 */
function SuggestedQuestionsField({
  hasReadySource,
}: {
  hasReadySource: boolean;
}) {
  const id = useId();
  const titleId = `${id}-title`;
  const queryClient = useQueryClient();
  const questionsKey = orpc.dashboard.suggestedQuestions.get.queryKey();
  const query = useQuery(orpc.dashboard.suggestedQuestions.get.queryOptions());
  // The owner's edits, while editing.
  const [draft, setDraft] = useState<string[] | null>(null);

  const saved = (data: SuggestedQuestionsData) => {
    queryClient.setQueryData(questionsKey, data);
    setDraft(null);
  };
  const save = useMutation(
    orpc.dashboard.suggestedQuestions.update.mutationOptions({
      onSuccess: saved,
    }),
  );
  const regenerate = useMutation(
    orpc.dashboard.suggestedQuestions.regenerate.mutationOptions({
      onSuccess: saved,
    }),
  );

  // New questions (regenerated, or written on the first read) swap in.
  const shown = query.data?.questions.join("\n") ?? "";
  const swapped = useChangedSinceMount(shown);
  const errors = draft ? draftErrors(draft) : [];
  const busy = save.isPending || regenerate.isPending;

  return (
    <Field orientation="row">
      <FieldContent>
        <FieldTitle id={titleId}>Suggested questions</FieldTitle>
        <FieldDescription>
          {query.data?.edited
            ? "You edited these, so they no longer follow your knowledge base. Regenerate to go back."
            : "Generated from your knowledge base and updated whenever it changes. Visitors can tap one before they've typed anything."}
        </FieldDescription>
      </FieldContent>

      <div className="flex min-w-0 flex-col gap-3">
        {draft !== null ? (
          <ul aria-labelledby={titleId} className="flex flex-col gap-2">
            {draft.map((question, index) => {
              const inputId = `${id}-q${index}`;
              const error = errors[index];
              return (
                <li key={index} className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2">
                    <Input
                      id={inputId}
                      value={question}
                      maxLength={WIDGET_LIMITS.suggestedQuestion}
                      aria-label={`Question ${index + 1}`}
                      onChange={(event) =>
                        setDraft((current) =>
                          current
                            ? current.map((value, i) =>
                                i === index ? event.target.value : value,
                              )
                            : current,
                        )
                      }
                      {...describedBy(inputId, error)}
                    />
                    <TooltipButton
                      variant="ghost"
                      size="icon-sm"
                      label={`Remove question ${index + 1}`}
                      tooltip="Remove question"
                      onClick={() =>
                        setDraft((current) =>
                          current
                            ? current.filter((_, i) => i !== index)
                            : current,
                        )
                      }
                    >
                      <XIcon />
                    </TooltipButton>
                  </div>
                  {error && (
                    <FieldError id={`${inputId}-error`}>{error}</FieldError>
                  )}
                </li>
              );
            })}
          </ul>
        ) : query.isPending ? (
          <div
            role="status"
            className="flex flex-col divide-y rounded-lg border"
          >
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-center gap-2.5 px-3 py-2.5">
                <Skeleton className="size-4 rounded-full" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            ))}
            <span className="sr-only">
              Writing questions from your knowledge base…
            </span>
          </div>
        ) : query.isError ? (
          <p className="text-sm text-muted-foreground">
            Couldn&apos;t load the questions.{" "}
            <Button
              variant="link"
              size="inline"
              onClick={() => query.refetch()}
            >
              Try again
            </Button>
          </p>
        ) : query.data.questions.length > 0 ? (
          <ul
            key={shown}
            data-swapped={swapped || undefined}
            aria-labelledby={titleId}
            className="flex flex-col divide-y rounded-lg border text-sm"
          >
            {query.data.questions.map((question) => (
              <li
                key={question}
                className="flex items-start gap-2.5 px-3 py-2.5"
              >
                <CircleHelpIcon
                  aria-hidden
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                />
                <span className="min-w-0 text-pretty">{question}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-lg border border-dashed px-3 py-2.5 text-sm text-muted-foreground">
            {hasReadySource
              ? "No questions yet. Write your own or regenerate them."
              : "Questions appear here once a knowledge source is Ready."}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {draft !== null ? (
            <>
              {draft.length < WIDGET_LIMITS.suggestedQuestions && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => setDraft([...draft, ""])}
                >
                  <PlusIcon data-icon="inline-start" />
                  Add question
                </Button>
              )}
              <span className="flex-1" />
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setDraft(null);
                  save.reset();
                }}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={busy || errors.some(Boolean)}
                onClick={() =>
                  save.mutate({ questions: draft.map((q) => q.trim()) })
                }
              >
                {save.isPending && <Spinner data-icon="inline-start" />}
                Save questions
              </Button>
            </>
          ) : (
            query.data && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    regenerate.reset();
                    setDraft(
                      query.data.questions.length > 0
                        ? [...query.data.questions]
                        : [""],
                    );
                  }}
                >
                  <PencilIcon data-icon="inline-start" />
                  Edit
                </Button>
                {hasReadySource && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => regenerate.mutate()}
                  >
                    {regenerate.isPending ? (
                      <Spinner data-icon="inline-start" />
                    ) : (
                      <RefreshCwIcon data-icon="inline-start" />
                    )}
                    {regenerate.isPending ? "Writing…" : "Regenerate"}
                  </Button>
                )}
              </>
            )
          )}
        </div>
        {(save.isError || regenerate.isError) && (
          <FieldError>
            {regenerate.isError
              ? "Couldn't write new questions right now. Try again."
              : "Couldn't save the questions. Try again."}
          </FieldError>
        )}
      </div>
    </Field>
  );
}
