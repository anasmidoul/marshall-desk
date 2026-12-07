"use client";

import { usePathname } from "next/navigation";

import { dashboardPageTitle } from "@/components/dashboard/nav-items";
import {
  ConnectionStatus,
  NotificationControl,
} from "@/components/realtime/realtime-status";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function SiteHeader() {
  const pathname = usePathname();

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4 lg:px-6">
      <Tooltip>
        <TooltipTrigger
          render={<SidebarTrigger size="icon-header" className="-ml-2" />}
        />
        <TooltipContent>Toggle sidebar</TooltipContent>
      </Tooltip>
      <Separator
        orientation="vertical"
        className="mr-2 ml-1 h-5 data-vertical:self-auto"
      />
      <h1 className="text-lg font-medium">{dashboardPageTitle(pathname)}</h1>
      <div className="ml-auto flex items-center gap-3">
        <ConnectionStatus />
        <NotificationControl />
      </div>
    </header>
  );
}
