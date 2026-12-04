"use client";

import { GlobeIcon, PlusIcon, XIcon } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { describedBy } from "@/components/auth/field-a11y";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { SettingsSection } from "./settings-section";

const HOSTNAME =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** Accepts "example.com", "https://example.com/pricing" or "Example.com". */
function parseDomain(input: string): string | null {
  const value = input.trim().toLowerCase();
  if (!value) return null;
  try {
    const host = new URL(value.includes("://") ? value : `https://${value}`)
      .hostname;
    return host === "localhost" || HOSTNAME.test(host) ? host : null;
  } catch {
    return null;
  }
}

type DomainsSectionProps = {
  domains: string[];
  onDomainsChange: (domains: string[]) => void;
};

export function DomainsSection({
  domains,
  onDomainsChange,
}: DomainsSectionProps) {
  const id = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  function add(event: FormEvent) {
    event.preventDefault();
    const domain = parseDomain(value);
    if (!domain) {
      setError("Enter a domain such as example.com.");
      return;
    }
    if (domain === "localhost" || domains.includes(domain)) {
      setError(`${domain} is already on the list.`);
      return;
    }
    setError(null);
    setValue("");
    onDomainsChange([...domains, domain]);
    setAnnouncement(`Added ${domain}.`);
  }

  return (
    <SettingsSection
      id="widget-domains"
      title="Allowed domains"
      titleId="widget-domains-title"
      description="The widget loads only on these sites. Add each subdomain you use. Changes apply right away."
    >
      <div className="flex flex-col">
        <form onSubmit={add} noValidate className="p-(--card-spacing)">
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
                onChange={(event) => {
                  setValue(event.target.value);
                  if (error) setError(null);
                }}
                {...describedBy(id, error)}
              />
              <Button type="submit" variant="outline" size="form">
                <PlusIcon data-icon="inline-start" />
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
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${domain}`}
                onClick={() => {
                  onDomainsChange(domains.filter((item) => item !== domain));
                  setAnnouncement(`Removed ${domain}.`);
                }}
              >
                <XIcon />
              </Button>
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
