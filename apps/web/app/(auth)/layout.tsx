import Link from "next/link";
import type { ReactNode } from "react";

import { BackgroundVideo } from "@/components/brand/background-video";
import { BrandGlyph, brandMarkVariants } from "@/components/brand/brand-mark";

/**
 * Shared by sign-in, sign-up, verify email, forgot/reset password and onboarding.
 * Pages swap only the form; the layout (and the video) stays mounted between them.
 * Session reads happen in each page, inside `<Suspense>`, never here.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-svh flex-1 lg:grid-cols-2">
      <div className="flex flex-col gap-4 bg-background p-6 text-foreground md:p-10">
        <div className="flex justify-center md:justify-start">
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
        <main className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-sm">{children}</div>
        </main>
      </div>
      <div className="relative hidden bg-ink lg:block">
        <BackgroundVideo mode="lg-only" />
      </div>
    </div>
  );
}
