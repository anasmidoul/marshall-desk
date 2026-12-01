import { cva, type VariantProps } from "class-variance-authority";
import { MessageCircle } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";

/** Circular brand disc. Placeholder glyph (lucide `MessageCircle` at 58% of the disc) until a real logo exists. */
export const brandMarkVariants = cva(
  "grid shrink-0 place-items-center rounded-full",
  {
    variants: {
      variant: {
        /** White disc on the black landing page, soft shadow, slight hover lift. */
        marketing:
          "bg-ink-foreground text-ink shadow-nav transition-transform duration-300 hover:scale-[1.04]",
        /** Primary-colored disc for light product surfaces (auth form column, dashboard sidebar). */
        product:
          "bg-primary text-primary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
      },
      size: {
        marketing: "size-12 tablet:size-[clamp(40px,4.4vw,46px)]",
        sm: "size-6",
        md: "size-8",
      },
    },
    defaultVariants: {
      variant: "marketing",
      size: "marketing",
    },
  },
);

export type BrandMarkProps = VariantProps<typeof brandMarkVariants> & {
  href?: string;
  label?: string;
  className?: string;
};

export function BrandMark({
  variant,
  size,
  href = "/",
  label = "MarshallDesk home",
  className,
}: BrandMarkProps) {
  return (
    <Link
      href={href}
      aria-label={label}
      className={cn(brandMarkVariants({ variant, size }), className)}
    >
      <BrandGlyph />
    </Link>
  );
}

/**
 * The glyph alone, for a mark that sits inside a larger link (mark + wordmark).
 * Wrap it in an element styled with `brandMarkVariants(...)`.
 */
export function BrandGlyph() {
  return (
    <MessageCircle aria-hidden strokeWidth={2.25} className="size-[58%]" />
  );
}
