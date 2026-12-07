"use client";

import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * An icon-only button with its name as a tooltip: every icon button in the
 * dashboard says what it does on hover and focus. `label` is the accessible
 * name; `tooltip` replaces it on screen when a shorter one reads better.
 */
export function TooltipButton({
  label,
  tooltip,
  children,
  ...props
}: ComponentProps<typeof Button> & { label: string; tooltip?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button aria-label={label} {...props} />}>
        {children}
      </TooltipTrigger>
      <TooltipContent>{tooltip ?? label}</TooltipContent>
    </Tooltip>
  );
}
