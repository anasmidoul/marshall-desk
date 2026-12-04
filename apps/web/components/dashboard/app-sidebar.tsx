import type * as React from "react";

import { BrandMark } from "@/components/brand/brand-mark";
import { NavMain } from "@/components/dashboard/nav-main";
import { NavUser, type DashboardUser } from "@/components/dashboard/nav-user";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar";

export function AppSidebar({
  user,
  ...props
}: React.ComponentProps<typeof Sidebar> & { user: DashboardUser }) {
  return (
    <Sidebar {...props}>
      <SidebarHeader>
        {/* px-1.5 centers the 32 px mark on the same axis as the nav icons. */}
        <div className="flex h-11 items-center gap-2.5 px-1.5">
          <BrandMark
            variant="product"
            size="md"
            href="/dashboard"
            label="MarshallDesk dashboard"
          />
          <span className="truncate text-base font-semibold group-data-[collapsible=icon]:hidden">
            MarshallDesk
          </span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <NavMain />
      </SidebarContent>
      <SidebarFooter>
        <NavUser user={user} />
      </SidebarFooter>
    </Sidebar>
  );
}
