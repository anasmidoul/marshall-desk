import Link from "next/link";
import type { ReactNode } from "react";

import { AuthShowcase } from "@/components/auth/showcase";
import { BrandGlyph, brandMarkVariants } from "@/components/brand/brand-mark";
import { Card, CardContent } from "@/components/ui/card";
import { geistPixel } from "@/lib/fonts";
import { cn } from "@/lib/utils";

/**
 * Shared by sign-in, sign-up, verify email, forgot/reset password and onboarding.
 * Pages swap only the form; the layout (and the video) stays mounted between them.
 * Session reads happen in each page, inside `<Suspense>`, never here.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div
      className={cn(
        geistPixel.variable,
        "grid h-svh grid-rows-[minmax(0,1fr)] overflow-clip bg-background lg:grid-cols-2",
      )}
    >
      <div className="relative isolate flex min-h-0 flex-col gap-6 px-(--pad) py-(--pad-y) text-foreground [--pad-y:var(--pad)] [--pad:--spacing(4)] sm:[--pad:--spacing(6)] md:[--pad:--spacing(10)] [@media(max-height:760px)]:gap-3 [@media(max-height:760px)]:[--pad-y:--spacing(4)]!">
        <div aria-hidden className="absolute inset-0 -z-1 bg-dot-matrix" />
        <div className="flex animate-slide-down justify-center motion-reduce:animate-none md:justify-start">
          <Link
            href="/"
            className="flex items-center gap-2 rounded-md font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <span
              className={brandMarkVariants({ variant: "product", size: "md" })}
            >
              <BrandGlyph />
            </span>
            MarshallDesk
          </Link>
        </div>
        {/* The page never scrolls; a window too short for the form scrolls only this. */}
        <main className="-mx-(--pad) -mb-(--pad-y) flex min-h-0 flex-1 overflow-y-auto px-(--pad) pb-(--pad-y)">
          <Card variant="auth" className="m-auto w-full max-w-md">
            <CardContent>{children}</CardContent>
          </Card>
        </main>
      </div>
      <AuthShowcase />
    </div>
  );
}
