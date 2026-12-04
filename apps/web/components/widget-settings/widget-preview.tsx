"use client";

import { useId, useState } from "react";

import { eyebrowVariants } from "@/components/ui/eyebrow";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { WidgetColor, WidgetPosition } from "@/components/widget/types";
import { WidgetLauncher } from "@/components/widget/widget-launcher";
import { WidgetPanel } from "@/components/widget/widget-panel";
import { cn } from "@/lib/utils";

import { MOCK_PREVIEW_EXCHANGE } from "./mock-data";

export type WidgetPreviewProps = {
  color: WidgetColor;
  position: WidgetPosition;
  agentName: string;
  avatarUrl: string | null;
  avatarSeed: string;
  workspaceName: string;
  greeting: string;
  suggestedQuestions: string[];
  agentOn: boolean;
  /** Shown in the mock address bar. */
  domain?: string;
  /** Hidden where the surrounding sheet already says what this is. */
  heading?: boolean;
  className?: string;
};

type Moment = "new" | "after";

/** The widget in a mock browser window, updated live from the settings. */
export function WidgetPreview({
  color,
  position,
  domain,
  heading = true,
  className,
  ...panel
}: WidgetPreviewProps) {
  const panelId = useId();
  const [open, setOpen] = useState(true);
  const [moment, setMoment] = useState<Moment>("new");
  const left = position === "bottom-left";

  return (
    <div className={cn("flex min-h-0 flex-col gap-3", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {heading && <h3 className={eyebrowVariants()}>Live preview</h3>}
        <ToggleGroup
          aria-label="Preview moment"
          variant="outline"
          spacing={0}
          value={[moment]}
          onValueChange={(value: string[]) => {
            const next = value[0] as Moment | undefined;
            if (!next) return;
            setMoment(next);
            setOpen(true);
          }}
        >
          <ToggleGroupItem value="new">New visitor</ToggleGroupItem>
          <ToggleGroupItem value="after">After a message</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <div
        data-widget-color={color}
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-muted/40 ring-1 ring-foreground/10"
      >
        <div
          aria-hidden
          className="flex h-11 shrink-0 items-center gap-3 border-b bg-card px-3"
        >
          <div className="flex gap-1.5">
            <span className="size-2 rounded-full bg-foreground/20" />
            <span className="size-2 rounded-full bg-foreground/20" />
            <span className="size-2 rounded-full bg-foreground/20" />
          </div>
          <div className="flex h-7 min-w-0 flex-1 items-center justify-center rounded-md border bg-background px-2.5 text-xs text-muted-foreground">
            <span className="truncate">{domain ?? "yourwebsite.com"}</span>
          </div>
        </div>
        <div
          className={cn(
            "flex min-h-0 flex-1 flex-col justify-end gap-3 bg-widget-wash p-4",
            left ? "items-start" : "items-end",
          )}
        >
          <div
            id={panelId}
            data-state={open ? "open" : "closed"}
            inert={!open}
            className={cn(
              "flex min-h-0 w-full max-w-90 flex-1 flex-col transition-[opacity,translate,scale] duration-200 ease-out-expo motion-reduce:transition-none",
              left ? "origin-bottom-left" : "origin-bottom-right",
              open ? "opacity-100" : "translate-y-2 scale-95 opacity-0",
            )}
          >
            <WidgetPanel
              {...panel}
              exchange={moment === "after" ? MOCK_PREVIEW_EXCHANGE : undefined}
              preview
              onClose={() => setOpen(false)}
              className="flex-1"
            />
          </div>
          <WidgetLauncher
            open={open}
            panelId={panelId}
            onToggle={() => setOpen((value) => !value)}
          />
        </div>
      </div>
    </div>
  );
}
