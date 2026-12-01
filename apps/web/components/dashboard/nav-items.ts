import { HouseIcon, InboxIcon, type LucideIcon } from "lucide-react";

export type DashboardNavItem = {
  title: string;
  href: "/dashboard" | "/dashboard/inbox";
  icon: LucideIcon;
};

export const dashboardNavItems: DashboardNavItem[] = [
  { title: "Home", href: "/dashboard", icon: HouseIcon },
  { title: "Inbox", href: "/dashboard/inbox", icon: InboxIcon },
];

/** Home matches only `/dashboard`; other items also match their sub-paths. */
export function isNavItemActive(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Title for the dashboard header, from the active nav item. */
export function dashboardPageTitle(pathname: string) {
  return (
    dashboardNavItems.find((item) => isNavItemActive(pathname, item.href))
      ?.title ?? "Home"
  );
}
