import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * A short label above a heading or a group, set in the display pixel face. For
 * a few words only: headings, form labels and body copy stay in Geist.
 */
const eyebrowVariants = cva(
  "font-display text-[0.8125rem] leading-4 tracking-wide uppercase",
  {
    variants: {
      variant: {
        accent: "text-primary-text",
        muted: "text-muted-foreground",
      },
    },
    defaultVariants: { variant: "accent" },
  },
);

function Eyebrow({
  className,
  variant,
  ...props
}: React.ComponentProps<"p"> & VariantProps<typeof eyebrowVariants>) {
  return (
    <p
      data-slot="eyebrow"
      className={cn(eyebrowVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Eyebrow, eyebrowVariants };
