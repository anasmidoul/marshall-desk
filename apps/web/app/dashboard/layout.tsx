import { cookies } from "next/headers";
import { Suspense, type ReactNode } from "react";

import { DashboardAccentProvider } from "@/components/dashboard/accent-provider";
import { AppSidebar } from "@/components/dashboard/app-sidebar";
import { DashboardShellSkeleton } from "@/components/dashboard/dashboard-shell-skeleton";
import { SiteHeader } from "@/components/dashboard/site-header";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { requireDashboardUser } from "@/lib/auth/routing";

/** Written by `SidebarProvider` whenever the desktop sidebar opens or collapses. */
const SIDEBAR_COOKIE_NAME = "sidebar_state";

export default function DashboardLayout({
  children,
}: LayoutProps<"/dashboard">) {
  // The session and sidebar cookie are request data, so the shell streams in
  // behind Suspense; the fallback is the static shell.
  return (
    <Suspense fallback={<DashboardShellSkeleton />}>
      <DashboardShell>{children}</DashboardShell>
    </Suspense>
  );
}

async function DashboardShell({ children }: { children: ReactNode }) {
  // The gate: redirects to sign-in, verify-email or onboarding as needed.
  // proxy.ts only redirects for convenience; this check is the real one.
  const [user, cookieStore] = await Promise.all([
    requireDashboardUser(),
    cookies(),
  ]);
  const defaultOpen = cookieStore.get(SIDEBAR_COOKIE_NAME)?.value !== "false";

  return (
    <DashboardAccentProvider>
      <TooltipProvider>
        <SidebarProvider defaultOpen={defaultOpen}>
          <AppSidebar collapsible="icon" variant="inset" user={user} />
          {/* Inset: content sits in a rounded panel; clip (not hidden) keeps sticky children working. */}
          <SidebarInset className="overflow-clip">
            <SiteHeader />
            {children}
          </SidebarInset>
        </SidebarProvider>
      </TooltipProvider>
    </DashboardAccentProvider>
  );
}
