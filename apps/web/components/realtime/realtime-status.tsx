"use client";

import { BellIcon, BellOffIcon, CheckIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { useDashboardRealtime } from "@/components/realtime/dashboard-realtime";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useNotificationAccess } from "@/lib/notifications/browser-notifications";

/** A blip shorter than this never shows. */
const RECONNECTING_DELAY_MS = 1_000;

/**
 * "Reconnecting…" while the workspace room is down after having been open;
 * nothing otherwise. Waits a second so a quick blip doesn't flash.
 */
export function ConnectionStatus() {
  const { status } = useDashboardRealtime();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (status !== "reconnecting") return;
    const timer = window.setTimeout(
      () => setVisible(true),
      RECONNECTING_DELAY_MS,
    );
    return () => {
      window.clearTimeout(timer);
      setVisible(false);
    };
  }, [status]);

  return (
    <span aria-live="polite" className="flex items-center">
      {visible && status === "reconnecting" && (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground transition-opacity duration-200 ease-out starting:opacity-0">
          <Spinner aria-hidden role="presentation" className="size-3.5" />
          Reconnecting…
        </span>
      )}
    </span>
  );
}

/** How long "Notifications on" stays after the owner turns them on. */
const CONFIRMATION_MS = 2_500;

/**
 * Turns on browser notifications. Asks for permission only on this click;
 * hidden when unsupported, gone once on (after a short confirmation), and
 * explains a block in the browser's settings. The tab badge and the sound
 * work either way.
 */
export function NotificationControl() {
  const [access, request] = useNotificationAccess();
  const [justEnabled, setJustEnabled] = useState(false);
  useEffect(() => {
    if (!justEnabled) return;
    const timer = window.setTimeout(
      () => setJustEnabled(false),
      CONFIRMATION_MS,
    );
    return () => window.clearTimeout(timer);
  }, [justEnabled]);

  if (access === "unsupported") return null;

  if (access === "granted") {
    return justEnabled ? (
      <span
        role="status"
        className="flex items-center gap-1.5 text-xs text-muted-foreground transition-opacity duration-200 ease-out starting:opacity-0"
      >
        <CheckIcon aria-hidden className="size-3.5" />
        Notifications on
      </span>
    ) : null;
  }

  if (access === "denied") {
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <span
              tabIndex={0}
              className="flex items-center gap-1.5 rounded-md px-1 text-xs text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          }
        >
          <BellOffIcon aria-hidden className="size-3.5" />
          <span className="hidden sm:inline">Notifications blocked</span>
          <span className="sr-only sm:hidden">Notifications blocked</span>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="end">
          Allow notifications for this site in your browser’s settings. The tab
          badge and sound still work.
        </TooltipContent>
      </Tooltip>
    );
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-muted-foreground active:scale-[0.97]"
      onClick={async () => {
        await request();
        if (Notification.permission === "granted") setJustEnabled(true);
      }}
    >
      <BellIcon data-icon="inline-start" />
      <span className="hidden sm:inline">Turn on notifications</span>
      <span className="sr-only sm:hidden">Turn on notifications</span>
    </Button>
  );
}
