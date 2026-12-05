import { WIDGET_COLORS, type WIDGET_POSITIONS } from "@marshal-desk/contract";

/** The eight widget color presets (PRD: no custom hex), from the contract. Tokens live in globals.css. */
export { WIDGET_COLORS };

export type WidgetColor = (typeof WIDGET_COLORS)[number];

export const WIDGET_COLOR_LABELS: Record<WidgetColor, string> = {
  blue: "Blue",
  indigo: "Indigo",
  violet: "Violet",
  pink: "Pink",
  red: "Red",
  orange: "Orange",
  green: "Green",
  slate: "Slate",
};

/** Presets light enough that dark text reads better on them than white. */
export const WIDGET_DARK_TEXT: ReadonlySet<WidgetColor> = new Set([
  "orange",
  "green",
]);

/** The corner of the page the widget sits in. */
export type WidgetPosition = (typeof WIDGET_POSITIONS)[number];
