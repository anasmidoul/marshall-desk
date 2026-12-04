"use client";

import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

function RadioGroup({ className, ...props }: RadioGroupPrimitive.Props) {
  return (
    <RadioGroupPrimitive
      data-slot="radio-group"
      className={cn("grid w-full gap-2", className)}
      {...props}
    />
  );
}

const radioGroupItemVariants = cva(
  "group/radio-group-item peer relative flex aspect-square shrink-0 rounded-full outline-none disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      variant: {
        default:
          "size-4 border border-input group-has-[:focus-visible]/field-label:ring-0 group-has-[:focus-visible]/field-label:not-data-checked:border-input after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 aria-invalid:aria-checked:border-primary dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground group-has-[:focus-visible]/field-label:data-checked:border-primary dark:data-checked:bg-primary",
        // Product: a widget color preset. Needs `data-widget-color` on the item.
        swatch:
          "size-9 items-center justify-center bg-widget text-widget-foreground ring-offset-2 ring-offset-card transition-shadow hover:ring-2 hover:ring-widget/40 focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:ring-2 data-checked:ring-widget",
        // Product: a picture choice. The item's children are the picture, the
        // `label` sits under it beside a radio dot.
        tile: "aspect-auto flex-col gap-2 rounded-xl border bg-card p-2 text-left text-sm font-medium transition-colors hover:border-foreground/30 focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:border-primary data-checked:ring-1 data-checked:ring-primary",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function RadioGroupItem({
  className,
  variant = "default",
  label,
  children,
  ...props
}: RadioPrimitive.Root.Props &
  VariantProps<typeof radioGroupItemVariants> & {
    /** The visible name of a `tile`. */
    label?: string;
  }) {
  return (
    <RadioPrimitive.Root
      data-slot="radio-group-item"
      data-variant={variant}
      className={cn(radioGroupItemVariants({ variant }), className)}
      {...props}
    >
      {variant === "tile" ? (
        <>
          {children}
          <span className="flex items-center justify-between gap-2 px-1">
            {label}
            <span
              aria-hidden
              className="flex size-4 items-center justify-center rounded-full border border-input group-data-checked/radio-group-item:border-primary"
            >
              <span className="size-2 rounded-full group-data-checked/radio-group-item:bg-primary" />
            </span>
          </span>
        </>
      ) : variant === "swatch" ? (
        <RadioPrimitive.Indicator
          data-slot="radio-group-indicator"
          className="size-2.5 rounded-full bg-widget-foreground"
        />
      ) : (
        <RadioPrimitive.Indicator
          data-slot="radio-group-indicator"
          className="flex size-4 items-center justify-center"
        >
          <span className="absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary-foreground" />
        </RadioPrimitive.Indicator>
      )}
    </RadioPrimitive.Root>
  );
}

export { RadioGroup, RadioGroupItem, radioGroupItemVariants };
