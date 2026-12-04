import type { WidgetColor, WidgetPosition } from "@/components/widget/types";
import { cn } from "@/lib/utils";

/**
 * A miniature of the owner's page with the open widget in one corner, in the
 * chosen color. The widget takes most of the picture and the page's own text
 * sits on the other side, so left and right read at a glance. Decorative: the
 * radio's label names the position.
 */
export function PositionPicture({
  position,
  color,
}: {
  position: WidgetPosition;
  color: WidgetColor;
}) {
  const left = position === "bottom-left";
  return (
    <span
      aria-hidden
      data-widget-color={color}
      className="relative block h-30 w-full overflow-hidden rounded-lg bg-muted/50 ring-1 ring-foreground/10"
    >
      <span
        className={cn(
          "absolute top-3 flex w-[20%] flex-col gap-1.5",
          left ? "right-2 items-end" : "left-2 items-start",
        )}
      >
        <span className="h-1.5 w-full rounded-full bg-foreground/15" />
        <span className="h-1.5 w-4/5 rounded-full bg-foreground/10" />
        <span className="h-1.5 w-3/5 rounded-full bg-foreground/10" />
      </span>
      <span
        className={cn(
          "absolute inset-y-1.5 flex w-[68%] flex-col gap-1",
          left ? "left-1.5 items-start" : "right-1.5 items-end",
        )}
      >
        <span className="flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-lg bg-background shadow-md ring-1 ring-foreground/10">
          <span className="flex h-6 shrink-0 items-center gap-1.5 bg-widget px-2">
            <span className="size-3 rounded-full bg-widget-foreground/60" />
            <span className="h-1.5 w-2/5 rounded-full bg-widget-foreground/80" />
          </span>
          <span className="flex flex-1 flex-col justify-center gap-1.5 px-2">
            <span className="h-3 w-3/5 rounded-full bg-muted" />
            <span className="h-3 w-2/5 self-end rounded-full bg-widget" />
            <span className="h-3 w-full rounded-full border" />
          </span>
        </span>
        <span className="size-4.5 shrink-0 rounded-full bg-widget shadow-sm" />
      </span>
    </span>
  );
}
