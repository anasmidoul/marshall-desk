"use client";

import {
  ClockIcon,
  GlobeIcon,
  LanguagesIcon,
  LinkIcon,
  MapPinIcon,
  MonitorSmartphoneIcon,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { VisitorAvatar } from "@/components/inbox/avatars";
import { STATE_BADGE_VARIANT } from "@/components/inbox/conversation-list";
import {
  STATE_LABELS,
  formatDateTime,
  formatLanguage,
  formatLocalTime,
  formatPageUrl,
  formatReferrer,
  formatTimezoneOffset,
} from "@/components/inbox/format";
import { useNow } from "@/components/inbox/hooks";
import type { Conversation } from "@/components/inbox/model";
import { Badge } from "@/components/ui/badge";
import { eyebrowVariants } from "@/components/ui/eyebrow";

/** One property: its name on the left, the value on the right. */
function Detail({
  icon: Icon,
  label,
  children,
}: {
  icon?: LucideIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <dt className="flex shrink-0 items-center gap-2 text-muted-foreground">
        {Icon && <Icon aria-hidden className="size-4" />}
        {label}
      </dt>
      <dd className="flex min-w-0 flex-col items-end text-right wrap-anywhere">
        {children}
      </dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1 border-t p-4">
      <h3 className={eyebrowVariants()}>{title}</h3>
      <dl className="flex flex-col divide-y">{children}</dl>
    </section>
  );
}

const UNKNOWN = <span className="text-muted-foreground">Unknown</span>;

/** PRD "Visitors": location, local time, language, device, page and referrer. */
export function VisitorDetails({
  conversation,
}: {
  conversation: Conversation;
}) {
  // Ticks every 15 s so the visitor's local time stays right to the minute.
  const now = useNow(15_000);
  const { visitor } = conversation;
  const location = [visitor.city, visitor.country].filter(Boolean).join(", ");
  const localTime = visitor.timezone
    ? formatLocalTime(now, visitor.timezone)
    : null;
  const device = [visitor.browser, visitor.os].filter(Boolean).join(" · ");

  return (
    <div className="flex flex-col">
      <div className="flex flex-col items-center gap-3 px-4 py-6 text-center">
        <VisitorAvatar visitor={visitor} className="size-16" />
        <div className="flex max-w-full min-w-0 flex-col">
          <span className="truncate text-base font-semibold">
            {visitor.label}
          </span>
          <span className="text-sm text-muted-foreground">
            Anonymous visitor
          </span>
        </div>
      </div>
      <Section title="Visitor details">
        <Detail icon={MapPinIcon} label="Location">
          {location || UNKNOWN}
        </Detail>
        <Detail icon={ClockIcon} label="Local time">
          {visitor.timezone && localTime ? (
            <>
              {localTime}
              <span className="text-xs text-muted-foreground">
                {formatTimezoneOffset(now, visitor.timezone)},{" "}
                {visitor.timezone}
              </span>
            </>
          ) : (
            UNKNOWN
          )}
        </Detail>
        <Detail icon={LanguagesIcon} label="Language">
          {visitor.language ? formatLanguage(visitor.language) : UNKNOWN}
        </Detail>
        <Detail icon={MonitorSmartphoneIcon} label="Device">
          {device || UNKNOWN}
        </Detail>
        <Detail icon={GlobeIcon} label="Page">
          {visitor.pageUrl ? (
            <span title={visitor.pageUrl}>
              {formatPageUrl(visitor.pageUrl)}
            </span>
          ) : (
            UNKNOWN
          )}
        </Detail>
        <Detail icon={LinkIcon} label="Referrer">
          <span title={visitor.referrer ?? undefined}>
            {formatReferrer(visitor.referrer)}
          </span>
        </Detail>
      </Section>
      <Section title="Conversation">
        <Detail label="Started">
          {formatDateTime(conversation.startedAt)}
        </Detail>
        <Detail label="State">
          <Badge variant={STATE_BADGE_VARIANT[conversation.state]}>
            {STATE_LABELS[conversation.state]}
          </Badge>
        </Detail>
        <Detail label="Messages">{conversation.messageCount}</Detail>
      </Section>
    </div>
  );
}
