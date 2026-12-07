import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,opacity,scale,translate] duration-150 ease-out-expo outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:scale-[0.97] motion-reduce:active:scale-100 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/80",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        // A bordered button that stays the color of the card it sits on.
        "outline-card":
          "border-border bg-card hover:bg-muted hover:text-foreground dark:border-input dark:hover:bg-muted/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
        // A name that opens something (a knowledge source's title): body
        // text color, underlined on hover.
        "quiet-link":
          "font-medium text-foreground underline-offset-4 hover:underline",
        // Marketing surface: white pill with a soft white glow (primary CTA on dark).
        glow: "rounded-full bg-ink-foreground font-semibold text-ink shadow-glow transition-[box-shadow,scale] duration-150 ease-out-expo hover:shadow-glow-strong active:scale-[0.97]",
        // Marketing surface: dark pill (secondary actions, menu trigger). Turns white while its popup is open.
        pill: "rounded-full bg-pill text-pill-foreground shadow-nav hover:-translate-y-px hover:bg-pill-hover hover:text-ink-foreground data-popup-open:bg-ink-foreground data-popup-open:text-ink",
        // Widget surface: tinted by the nearest data-widget-color (see globals.css).
        // The launcher and the composer's send button.
        widget:
          "rounded-full bg-widget text-widget-foreground shadow-md hover:bg-widget/90 focus-visible:border-widget focus-visible:ring-widget/40",
        // Icon button on the tinted panel header.
        "widget-header":
          "text-widget-foreground hover:bg-widget-foreground/15 focus-visible:border-widget-foreground focus-visible:ring-widget-foreground/40 aria-expanded:bg-widget-foreground/15",
        // A suggested question: one full-width row of the list card under
        // the greeting (it wraps freely), with a trailing arrow in the
        // widget color.
        "widget-suggestion":
          "w-full justify-between rounded-none border-0 text-left active:not-aria-[haspopup]:scale-100 leading-snug font-normal whitespace-normal text-foreground hover:bg-widget/10 focus-visible:ring-inset focus-visible:ring-widget/40 aria-disabled:pointer-events-none [&_svg]:text-widget dark:hover:bg-widget/20",
        // Quiet text action inside the widget, such as "Talk to a human".
        "widget-quiet":
          "h-auto gap-1.5 px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-widget/40",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
        // The dashboard header's sidebar toggle.
        "icon-header": "size-10 [&_svg:not([class*='size-'])]:size-5",
        // Marketing sizes: match the nav pill height, and the hero CTA.
        nav: "h-[clamp(44px,5.2vw,48px)] px-[clamp(16px,2vw,22px)] text-[clamp(13px,1.4vw,15px)] tracking-[-0.01em]",
        cta: "h-auto px-[clamp(22px,3vw,28px)] py-[clamp(11px,1.6vh,13px)] text-[clamp(13.5px,1.5vw,14.5px)]",
        "icon-nav": "size-12",
        // Auth forms: a taller control.
        form: "h-10 gap-2 px-4",
        // A row of a list card (suggested questions): grows with its text.
        row: "h-auto gap-3 px-4 py-3",
        // Widget launcher (56 px disc).
        "icon-launcher":
          "size-14 hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 [&_svg:not([class*='size-'])]:size-6",
        // Inline text action (a `link` inside a sentence or beside a label): no box.
        inline: "h-auto gap-1 rounded-sm p-0 underline underline-offset-4",
        // Text-sized, no box and no underline of its own (the variant decides).
        text: "h-auto gap-1 rounded-sm p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
