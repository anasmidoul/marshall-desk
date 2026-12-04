import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";

/**
 * One area of the widget settings: a heading and a line about it, then a card
 * of rows.
 */
export function SettingsSection({
  id,
  title,
  titleId,
  description,
  action,
  children,
}: {
  /** Anchor for the setup checklist. */
  id?: string;
  title: string;
  titleId: string;
  description: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className="flex scroll-mt-6 flex-col gap-3"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 id={titleId} className="text-base font-semibold">
            {title}
          </h3>
          <p className="text-sm text-pretty text-muted-foreground">
            {description}
          </p>
        </div>
        {action}
      </div>
      <Card variant="rows">{children}</Card>
    </section>
  );
}
