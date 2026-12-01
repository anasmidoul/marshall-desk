"use client";

import { EllipsisVerticalIcon, LogOutIcon } from "lucide-react";

import { FormAlert } from "@/components/auth/form-alert";
import { useSignOut } from "@/components/auth/use-sign-out";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";

export type DashboardUser = { id: string; name: string; email: string };

/** Up to two initials from the name ("Ada Lovelace" → "AL"), else the email's first letter. */
export function getInitials({
  name,
  email,
}: Pick<DashboardUser, "name" | "email">) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length > 0) {
    const first = words[0]!;
    const last = words.length > 1 ? words[words.length - 1]! : "";
    return (first[0]! + (last[0] ?? "")).toUpperCase();
  }
  return (email.trim()[0] ?? "?").toUpperCase();
}

function UserIdentity({ user }: { user: DashboardUser }) {
  return (
    <>
      <Avatar>
        <AvatarFallback>{getInitials(user)}</AvatarFallback>
      </Avatar>
      <div className="grid flex-1 text-left text-sm leading-tight">
        <span className="truncate font-medium">{user.name || user.email}</span>
        <span className="truncate text-xs text-muted-foreground">
          {user.email}
        </span>
      </div>
    </>
  );
}

export function NavUser({ user }: { user: DashboardUser }) {
  const { isMobile } = useSidebar();
  const signOut = useSignOut();

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton size="lg" className="aria-expanded:bg-muted" />
            }
          >
            <UserIdentity user={user} />
            <EllipsisVerticalIcon className="ml-auto" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="min-w-56"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5">
                  <UserIdentity user={user} />
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {/* Stays open while signing out, so a failure can be shown here. */}
              <DropdownMenuItem
                closeOnClick={false}
                disabled={signOut.pending}
                onClick={signOut.signOut}
              >
                {signOut.pending ? <Spinner /> : <LogOutIcon />}
                Log out
              </DropdownMenuItem>
            </DropdownMenuGroup>
            {signOut.error ? (
              <FormAlert tone="error">{signOut.error}</FormAlert>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
