"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { BrandMark } from "@/components/brand/brand-mark";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from "@/components/ui/navigation-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { authClient } from "@/lib/auth/client";
import { cn } from "@/lib/utils";

import { accountLinks, navLinks } from "./content";

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const burgerRef = useRef<HTMLButtonElement>(null);

  // Nothing renders until the session is known, so the link never flips.
  const session = authClient.useSession();
  const account = session.isPending
    ? null
    : session.data
      ? accountLinks.signedIn
      : accountLinks.signedOut;

  // Close the mobile menu when the viewport grows past the mobile breakpoint.
  useEffect(() => {
    const query = window.matchMedia("(min-width: 45rem)");
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return (
    <header className="relative z-60 flex w-full max-w-180 shrink-0 animate-slide-down items-center justify-between gap-[clamp(18px,2.8vw,28px)] motion-reduce:animate-none tablet:justify-center">
      <BrandMark />

      <NavigationMenu className="hidden h-[clamp(44px,5.2vw,48px)] max-w-[430px] flex-1 rounded-full bg-ink-foreground px-2 py-1 shadow-nav tablet:flex">
        <NavigationMenuList className="w-full justify-between">
          {navLinks.map((link) => (
            <NavigationMenuItem key={link.label}>
              <NavigationMenuLink
                variant="pill"
                active={link.active}
                render={<Link href={link.href} />}
              >
                {link.label}
              </NavigationMenuLink>
            </NavigationMenuItem>
          ))}
        </NavigationMenuList>
      </NavigationMenu>

      {account ? (
        <Link
          href={account.href}
          className={cn(
            buttonVariants({ variant: "pill", size: "nav" }),
            "hidden tablet:inline-flex",
          )}
        >
          {account.label}
        </Link>
      ) : null}

      <Button
        ref={burgerRef}
        variant="pill"
        size="icon-nav"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        data-popup-open={open ? "" : undefined}
        onClick={() => setOpen((value) => !value)}
        className="tablet:hidden"
      >
        <BurgerIcon />
      </Button>

      <Sheet
        open={open}
        modal="trap-focus"
        onOpenChange={(next, details) => {
          // The burger sits above the overlay; let its own click toggle the menu.
          const target = details?.event?.target;
          if (
            !next &&
            target instanceof Node &&
            burgerRef.current?.contains(target)
          )
            return;
          setOpen(next);
        }}
      >
        <SheetContent
          side="top"
          showCloseButton={false}
          overlayClassName="bg-ink/60 supports-backdrop-filter:backdrop-blur-[6px]"
          className="mx-auto max-w-md gap-1 rounded-[28px] border-0 px-[18px] pt-[22px] pb-5 shadow-sheet data-[side=top]:inset-x-3.5 data-[side=top]:top-21 data-[side=top]:border-b-0"
        >
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <NavigationMenu orientation="vertical" className="w-full max-w-none">
            <NavigationMenuList className="w-full flex-col gap-1">
              {navLinks.map((link, index) => (
                <NavigationMenuItem
                  key={link.label}
                  className="w-full animate-link-in motion-reduce:animate-none"
                  style={{ animationDelay: `${0.06 + index * 0.05}s` }}
                >
                  <NavigationMenuLink
                    variant="pill"
                    active={link.active}
                    className="w-full py-3 text-base data-active:after:bottom-2"
                    render={
                      <Link href={link.href} onClick={() => setOpen(false)} />
                    }
                  >
                    {link.label}
                  </NavigationMenuLink>
                </NavigationMenuItem>
              ))}
            </NavigationMenuList>
          </NavigationMenu>
          {account ? (
            <Link
              href={account.href}
              onClick={() => setOpen(false)}
              className={cn(
                buttonVariants({ variant: "pill", size: "nav" }),
                "mt-2 w-full animate-link-in motion-reduce:animate-none",
              )}
              style={{ animationDelay: `${0.06 + navLinks.length * 0.05}s` }}
            >
              {account.label}
            </Link>
          ) : null}
        </SheetContent>
      </Sheet>
    </header>
  );
}

/** Three bars that fold into an X while the menu is open (driven by the button's data-popup-open). */
function BurgerIcon() {
  const bar =
    "absolute left-0 h-[1.5px] w-full rounded-full bg-ink-foreground transition-all duration-300 group-data-popup-open/button:bg-ink";
  return (
    <span aria-hidden className="relative block h-[14.5px] w-[18px]">
      <span
        className={cn(
          bar,
          "top-0 group-data-popup-open/button:translate-y-[6.5px] group-data-popup-open/button:rotate-45",
        )}
      />
      <span
        className={cn(
          bar,
          "top-[6.5px] group-data-popup-open/button:opacity-0",
        )}
      />
      <span
        className={cn(
          bar,
          "top-[13px] group-data-popup-open/button:-translate-y-[6.5px] group-data-popup-open/button:-rotate-45",
        )}
      />
    </span>
  );
}
