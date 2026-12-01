"use client";

import { usePathname } from "next/navigation";

import { dashboardPageTitle } from "@/components/dashboard/nav-items";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

export function SiteHeader() {
  const pathname = usePathname();

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4 lg:px-6">
      <SidebarTrigger className="-ml-1" />
      <Separator
        orientation="vertical"
        className="mx-2 h-4 data-vertical:self-auto"
      />
      <h1 className="text-base font-medium">{dashboardPageTitle(pathname)}</h1>
    </header>
  );
}
