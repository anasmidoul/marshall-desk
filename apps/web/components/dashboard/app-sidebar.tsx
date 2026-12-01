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
        {/* px-1 centers the 24 px mark on the same axis as the nav icons in icon mode. */}
        <div className="flex h-8 items-center gap-2 px-1">
          <BrandMark
            variant="product"
            size="sm"
            href="/dashboard"
            label="MarshallDesk dashboard"
          />
          <span className="truncate text-sm font-semibold group-data-[collapsible=icon]:hidden">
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
