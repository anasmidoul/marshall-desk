"use client";

import {
  EllipsisVerticalIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  SunIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useMemo } from "react";

import { FormAlert } from "@/components/auth/form-alert";
import { useSignOut } from "@/components/auth/use-sign-out";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import { generatedAvatar } from "@/lib/avatar";

export type DashboardUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
};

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

/** The owner's photo, or an avatar generated from their name (PRD). */
function UserAvatar({ user }: { user: DashboardUser }) {
  const seed = user.name || user.email;
  const generated = useMemo(() => generatedAvatar(seed), [seed]);
  return (
    <Avatar className="size-9">
      <AvatarImage
        src={user.image ?? generated}
        alt=""
        referrerPolicy="no-referrer"
      />
      <AvatarFallback>{getInitials(user)}</AvatarFallback>
    </Avatar>
  );
}

function UserIdentity({ user }: { user: DashboardUser }) {
  return (
    <>
      <UserAvatar user={user} />
      <div className="grid flex-1 text-left text-sm leading-tight">
        <span className="truncate font-medium text-foreground">
          {user.name || user.email}
        </span>
        <span className="truncate text-xs text-foreground/70">
          {user.email}
        </span>
      </div>
    </>
  );
}

const THEMES = [
  { value: "light", label: "Light", icon: SunIcon },
  { value: "dark", label: "Dark", icon: MoonIcon },
  { value: "system", label: "System", icon: MonitorIcon },
] as const;

function ThemeMenu() {
  const { theme, setTheme } = useTheme();
  const ActiveIcon =
    theme === "dark" ? MoonIcon : theme === "light" ? SunIcon : MonitorIcon;
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <ActiveIcon />
        Theme
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuRadioGroup
          value={theme ?? "system"}
          onValueChange={setTheme}
        >
          {THEMES.map(({ value, label, icon: Icon }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <Icon />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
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
              <SidebarMenuButton
                size="account"
                className="aria-expanded:bg-muted"
              />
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
              <ThemeMenu />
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
