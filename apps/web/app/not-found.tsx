import { CompassIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { BrandGlyph, brandMarkVariants } from "@/components/brand/brand-mark";
import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Page not found · MarshallDesk" };

/** Any unmatched URL, and `notFound()` outside a segment with its own page. */
export default function NotFound() {
  return (
    <div className="flex min-h-svh flex-1 flex-col gap-4 bg-background p-6 text-foreground md:p-10">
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
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CompassIcon />
            </EmptyMedia>
            <EmptyTitle>Page not found</EmptyTitle>
            <EmptyDescription>
              That page doesn&apos;t exist or has moved.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row justify-center">
            <Link href="/dashboard" className={cn(buttonVariants())}>
              Go to your dashboard
            </Link>
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "outline" }))}
            >
              Back to home
            </Link>
          </EmptyContent>
        </Empty>
      </main>
    </div>
  );
}
