"use client";

import { AVATAR_CONTENT_TYPES, WIDGET_LIMITS } from "@marshal-desk/contract";
import { useId } from "react";

import { describedBy } from "@/components/auth/field-a11y";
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
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  WIDGET_COLOR_LABELS,
  WIDGET_COLORS,
  WIDGET_DARK_TEXT,
  type WidgetColor,
  type WidgetPosition,
} from "@/components/widget/types";
import { WidgetAvatar } from "@/components/widget/widget-avatar";

import { DropZone } from "./drop-zone";
import { PositionPicture } from "./position-picture";
import { SettingsSection } from "./settings-section";
import type { AvatarUploadState } from "./use-avatar-upload";

const POSITIONS: { value: WidgetPosition; label: string }[] = [
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];

type AppearanceSectionProps = {
  agentName: string;
  agentNameError?: string;
  /** What to show: the uploading file's local preview, else the saved avatar. */
  avatarUrl: string | null;
  /** An uploaded avatar is saved (so it can be removed). */
  hasSavedAvatar: boolean;
  avatarUpload: AvatarUploadState;
  avatarSeed: string;
  color: WidgetColor;
  position: WidgetPosition;
  greeting: string;
  greetingError?: string;
  onAgentNameChange: (name: string) => void;
  onAvatarPick: (file: File | undefined) => void;
  onAvatarRemove: () => void;
  onAvatarRetry: () => void;
  onColorChange: (color: WidgetColor) => void;
  onPositionChange: (position: WidgetPosition) => void;
  onGreetingChange: (greeting: string) => void;
};

/** How the agent introduces itself and how the widget looks. */
export function AppearanceSection({
  agentName,
  agentNameError,
  avatarUrl,
  hasSavedAvatar,
  avatarUpload,
  avatarSeed,
  color,
  position,
  greeting,
  greetingError,
  onAgentNameChange,
  onAvatarPick,
  onAvatarRemove,
  onAvatarRetry,
  onColorChange,
  onPositionChange,
  onGreetingChange,
}: AppearanceSectionProps) {
  const id = useId();
  const nameId = `${id}-name`;
  const avatarId = `${id}-avatar`;
  const colorId = `${id}-color`;
  const positionId = `${id}-position`;
  const greetingId = `${id}-greeting`;
  const avatarBusy =
    avatarUpload.status === "uploading" || avatarUpload.status === "removing";
  const avatarError =
    avatarUpload.status === "rejected" || avatarUpload.status === "failed"
      ? avatarUpload.message
      : null;
  // A failed removal offers Retry instead; otherwise a saved image can always
  // be removed, even next to an upload error.
  const canRemoveAvatar =
    hasSavedAvatar &&
    !(avatarUpload.status === "failed" && avatarUpload.file === null);
  const removeAvatar = (
    <Button
      variant="link"
      size="inline"
      disabled={avatarBusy}
      onClick={onAvatarRemove}
    >
      Remove your image
    </Button>
  );

  return (
    <SettingsSection
      title="Appearance"
      titleId={`${id}-title`}
      description="How the widget looks on your website."
    >
      <FieldGroup variant="rows">
        <Field
          orientation="row"
          data-invalid={agentNameError ? true : undefined}
        >
          <FieldContent>
            <FieldLabel htmlFor={nameId}>Agent name</FieldLabel>
            <FieldDescription id={`${nameId}-hint`}>
              Shown at the top of the widget and next to your agent&apos;s
              messages.
            </FieldDescription>
          </FieldContent>
          <div className="flex min-w-0 flex-col gap-1.5">
            <InputGroup variant="form">
              <InputGroupInput
                id={nameId}
                value={agentName}
                maxLength={WIDGET_LIMITS.agentName}
                autoComplete="off"
                onChange={(event) => onAgentNameChange(event.target.value)}
                {...describedBy(nameId, agentNameError, { hint: true })}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupText className="text-xs tabular-nums">
                  {agentName.length}/{WIDGET_LIMITS.agentName}
                </InputGroupText>
              </InputGroupAddon>
            </InputGroup>
            {agentNameError && (
              <FieldError id={`${nameId}-error`}>{agentNameError}</FieldError>
            )}
          </div>
        </Field>

        <Field orientation="row">
          <FieldContent>
            <FieldTitle>Agent avatar</FieldTitle>
            <FieldDescription>
              Shown next to your agent&apos;s messages. Optional.
            </FieldDescription>
          </FieldContent>
          <div className="flex min-w-0 flex-col gap-2">
            <div data-widget-color={color} className="flex items-center gap-4">
              <WidgetAvatar
                avatarUrl={avatarUrl}
                seed={avatarSeed}
                size="lg"
                className="size-16"
              />
              <DropZone
                title={
                  avatarUpload.status === "uploading"
                    ? "Uploading…"
                    : avatarUpload.status === "removing"
                      ? "Removing…"
                      : hasSavedAvatar
                        ? "Replace the image"
                        : "Drop an image"
                }
                hint="PNG, JPEG or WebP, up to 2 MB."
                accept={AVATAR_CONTENT_TYPES.join(",")}
                describedBy={`${avatarId}-message`}
                busy={avatarBusy}
                disabled={avatarBusy}
                onFiles={(files) => onAvatarPick(files[0])}
                className="flex-1"
              />
            </div>
            {avatarError ? (
              <>
                <FieldError id={`${avatarId}-message`}>
                  {avatarError}
                  {avatarUpload.status === "failed" && (
                    <>
                      {" "}
                      <Button
                        variant="link"
                        size="inline"
                        onClick={onAvatarRetry}
                      >
                        Retry
                      </Button>
                    </>
                  )}
                </FieldError>
                {canRemoveAvatar && (
                  <FieldDescription>{removeAvatar}</FieldDescription>
                )}
              </>
            ) : (
              <FieldDescription id={`${avatarId}-message`} aria-live="polite">
                {avatarUpload.status === "uploading"
                  ? "Uploading your image…"
                  : canRemoveAvatar
                    ? removeAvatar
                    : "Until you add one, your agent gets a generated avatar."}
              </FieldDescription>
            )}
          </div>
        </Field>

        <Field orientation="row">
          <FieldContent>
            <FieldTitle id={colorId}>Accent color</FieldTitle>
            <FieldDescription>
              Used for the header, the launcher and visitor messages.
            </FieldDescription>
          </FieldContent>
          <div className="@container/swatches flex min-w-0 flex-col gap-3">
            {/* One line of eight, or two even lines of four. */}
            <RadioGroup
              value={color}
              onValueChange={(value) => onColorChange(value as WidgetColor)}
              aria-labelledby={colorId}
              className="w-fit grid-cols-4 gap-3 p-1 @[23.75rem]/swatches:grid-cols-8"
            >
              {WIDGET_COLORS.map((preset) => (
                <RadioGroupItem
                  key={preset}
                  variant="swatch"
                  value={preset}
                  data-widget-color={preset}
                  aria-label={WIDGET_COLOR_LABELS[preset]}
                  title={WIDGET_COLOR_LABELS[preset]}
                />
              ))}
            </RadioGroup>
            <FieldDescription aria-live="polite">
              {WIDGET_COLOR_LABELS[color]}, with{" "}
              {WIDGET_DARK_TEXT.has(color) ? "dark" : "white"} text so it stays
              readable.
            </FieldDescription>
          </div>
        </Field>

        <Field orientation="row">
          <FieldContent>
            <FieldTitle id={positionId}>Position</FieldTitle>
            <FieldDescription>
              Which corner of the page the launcher sits in.
            </FieldDescription>
          </FieldContent>
          <RadioGroup
            value={position}
            onValueChange={(value) => onPositionChange(value as WidgetPosition)}
            aria-labelledby={positionId}
            className="max-w-md grid-cols-2 gap-3"
          >
            {POSITIONS.map(({ value, label }) => (
              <RadioGroupItem
                key={value}
                variant="tile"
                value={value}
                label={label}
              >
                <PositionPicture position={value} color={color} />
              </RadioGroupItem>
            ))}
          </RadioGroup>
        </Field>

        <Field
          orientation="row"
          data-invalid={greetingError ? true : undefined}
        >
          <FieldContent>
            <FieldLabel htmlFor={greetingId}>Greeting</FieldLabel>
            <FieldDescription id={`${greetingId}-hint`}>
              The first message visitors see. Suggested questions from your
              knowledge base appear under it.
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
      </FieldGroup>
    </SettingsSection>
  );
}
