"use client";

import { CircleCheckIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type SaveBarProps = {
  dirty: boolean;
  /** Briefly true after a save, to confirm it. */
  justSaved: boolean;
  canSave: boolean;
  onDiscard: () => void;
  onSave: () => void;
};

const noopSubscribe = () => () => {};

/** Sticky bar at the bottom of the settings column while there are unsaved changes. */
export function SaveBar({
  dirty,
  justSaved,
  canSave,
  onDiscard,
  onSave,
}: SaveBarProps) {
  const isMac = useSyncExternalStore(
    noopSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.userAgent),
    () => false,
  );

  return (
    <div className="pointer-events-none sticky bottom-4 z-10 flex justify-center">
      <div role="status" aria-live="polite" className="w-full">
        {dirty ? (
          <div className="pointer-events-auto flex w-full items-center gap-3 rounded-xl bg-popover py-2 pr-2 pl-4 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 animate-in duration-300 ease-out-expo fade-in slide-in-from-bottom-2 motion-reduce:animate-none">
            <span className="size-2 shrink-0 rounded-full bg-warning-foreground" />
            <p className="min-w-0 flex-1 truncate font-medium">
              Unsaved changes
            </p>
            <Button variant="ghost" onClick={onDiscard}>
              Discard
            </Button>
            <Tooltip>
              <TooltipTrigger
                render={<Button onClick={onSave} disabled={!canSave} />}
              >
                Save
              </TooltipTrigger>
              <TooltipContent>
                <KbdGroup>
                  <Kbd>{isMac ? "⌘" : "Ctrl"}</Kbd>
                  <Kbd>S</Kbd>
                </KbdGroup>
              </TooltipContent>
            </Tooltip>
          </div>
        ) : justSaved ? (
          <div className="pointer-events-auto mx-auto flex w-fit items-center gap-2 rounded-xl bg-popover px-4 py-2.5 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 animate-in duration-300 ease-out-expo fade-in slide-in-from-bottom-2 motion-reduce:animate-none">
            <CircleCheckIcon className="size-4" aria-hidden />
            Settings saved
          </div>
        ) : null}
      </div>
    </div>
  );
}
