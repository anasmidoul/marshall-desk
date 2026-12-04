"use client";

import { MessageCircleIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type WidgetLauncherProps = {
  open: boolean;
  onToggle: () => void;
  /** id of the panel it opens, for `aria-controls`. */
  panelId?: string;
  className?: string;
};

/** The round button in the page corner that opens and closes the widget. */
export function WidgetLauncher({
  open,
  onToggle,
  panelId,
  className,
}: WidgetLauncherProps) {
  return (
    <Button
      variant="widget"
      size="icon-launcher"
      aria-expanded={open}
      aria-controls={panelId}
      aria-label={open ? "Close messages" : "Open messages"}
      onClick={onToggle}
      className={className}
    >
      <span className="relative flex size-6 items-center justify-center">
        <MessageCircleIcon
          aria-hidden
          className={cn(
            "absolute transition-[opacity,scale,rotate] duration-200 ease-out-expo motion-reduce:transition-none",
            open ? "scale-50 -rotate-45 opacity-0" : "scale-100 opacity-100",
          )}
        />
        <XIcon
          aria-hidden
          className={cn(
            "absolute transition-[opacity,scale,rotate] duration-200 ease-out-expo motion-reduce:transition-none",
            open ? "scale-100 opacity-100" : "scale-50 rotate-45 opacity-0",
          )}
        />
      </span>
    </Button>
  );
}
