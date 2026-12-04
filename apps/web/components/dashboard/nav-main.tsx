"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  dashboardNavItems,
  isNavItemActive,
} from "@/components/dashboard/nav-items";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";

export function NavMain() {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();

  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <SidebarMenu className="gap-2">
          {dashboardNavItems.map((item) => (
            <SidebarMenuItem key={item.href}>
              <SidebarMenuButton
                size="nav"
                tooltip={item.title}
                isActive={isNavItemActive(pathname, item.href)}
                render={<Link href={item.href} />}
                onClick={() => setOpenMobile(false)}
              >
                <item.icon />
                <span>{item.title}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
