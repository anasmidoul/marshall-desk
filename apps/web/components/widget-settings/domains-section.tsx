"use client";

import { WIDGET_LIMITS, type WidgetSettingsData } from "@marshal-desk/contract";
import { ORPCError } from "@orpc/client";
import { useMutation } from "@tanstack/react-query";
import { GlobeIcon, PlusIcon, XIcon } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { describedBy } from "@/components/auth/field-a11y";
import { TooltipButton } from "@/components/dashboard/tooltip-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { GENERIC_ERROR, NETWORK_ERROR } from "@/lib/errors";
import { orpc } from "@/lib/orpc/client";

import { SettingsSection } from "./settings-section";

const DOMAIN_HINT = "Enter a domain such as example.com.";

/** The field message for a failed add or remove. */
function failureMessage(error: unknown): string {
  if (error instanceof ORPCError) {
    switch (error.code) {
      // The contract's messages are written for this field.
      case "INVALID_DOMAIN":
      case "DOMAIN_EXISTS":
      case "DOMAIN_LIMIT":
        return error.message;
      case "BAD_REQUEST":
        return DOMAIN_HINT;
    }
  }
  return error instanceof TypeError ? NETWORK_ERROR : GENERIC_ERROR;
}

type DomainsSectionProps = {
  /** Normalized hostnames, oldest first. */
  domains: string[];
  /** Receives the saved settings after each add or remove. */
  onSaved: (settings: WidgetSettingsData) => void;
};

/**
 * Allowed domains. Each add and remove is saved at once (no autosave delay);
 * the server normalizes what's typed and rejects duplicates and a 21st domain.
 */
export function DomainsSection({ domains, onSaved }: DomainsSectionProps) {
  const id = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const add = useMutation(
    orpc.dashboard.domains.add.mutationOptions({
      onSuccess: (settings) => {
        onSaved(settings);
        setValue("");
        const added = settings.allowedDomains.at(-1);
        setAnnouncement(added ? `Added ${added}.` : "");
      },
      onError: (failure) => setError(failureMessage(failure)),
    }),
  );
  const remove = useMutation(
    orpc.dashboard.domains.remove.mutationOptions({
      onSuccess: (settings, { domain }) => {
        onSaved(settings);
        setAnnouncement(`Removed ${domain}.`);
      },
      onError: (failure, { domain }) =>
        setError(
          failure instanceof TypeError
            ? NETWORK_ERROR
            : `Couldn't remove ${domain}. Try again.`,
        ),
    }),
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (add.isPending) return;
    if (!value.trim()) {
      setError(DOMAIN_HINT);
      return;
    }
    setError(null);
    add.mutate({ domain: value });
  }

  const removing = remove.isPending ? remove.variables.domain : null;

  return (
    <SettingsSection
      id="widget-domains"
      title="Allowed domains"
      titleId="widget-domains-title"
      description={`The widget loads only on these sites, up to ${WIDGET_LIMITS.allowedDomains}. Add each subdomain you use. Changes apply right away.`}
    >
      <div className="flex flex-col">
        <form onSubmit={submit} noValidate className="p-(--card-spacing)">
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor={id} className="sr-only">
              Domain
            </FieldLabel>
            <div className="flex gap-2">
              <Input
                id={id}
                variant="form"
                value={value}
                placeholder="example.com"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                inputMode="url"
                maxLength={300}
                onChange={(event) => {
                  setValue(event.target.value);
                  if (error) setError(null);
                }}
                {...describedBy(id, error)}
              />
              <Button
                type="submit"
                variant="outline"
                size="form"
                disabled={add.isPending}
              >
                {add.isPending ? (
                  <Spinner data-icon="inline-start" aria-hidden />
                ) : (
                  <PlusIcon data-icon="inline-start" />
                )}
                Add
              </Button>
            </div>
            <FieldError id={`${id}-error`}>{error}</FieldError>
          </Field>
        </form>

        <ul
          aria-label="Allowed domains"
          className="flex flex-col divide-y border-t"
        >
          {domains.map((domain) => (
            <li
              key={domain}
              className="flex min-h-12 items-center gap-3 px-(--card-spacing) py-2"
            >
              <GlobeIcon
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate">{domain}</span>
              <TooltipButton
                variant="ghost"
                size="icon-sm"
                label={`Remove ${domain}`}
                tooltip="Remove"
                disabled={removing !== null}
                onClick={() => {
                  setError(null);
                  remove.mutate({ domain });
                }}
              >
                {removing === domain ? <Spinner aria-hidden /> : <XIcon />}
              </TooltipButton>
            </li>
          ))}
          <li className="flex min-h-12 items-center gap-3 px-(--card-spacing) py-2">
            <GlobeIcon
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden
            />
            <span className="min-w-0 flex-1 truncate">localhost</span>
            <Badge variant="secondary">Always allowed</Badge>
          </li>
        </ul>
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
      </div>
    </SettingsSection>
  );
}
