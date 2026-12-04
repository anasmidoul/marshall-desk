/** The eight widget color presets (PRD: no custom hex). Tokens live in globals.css. */
export const WIDGET_COLORS = [
  "blue",
  "indigo",
  "violet",
  "pink",
  "red",
  "orange",
  "green",
  "slate",
] as const;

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
export type WidgetPosition = "bottom-left" | "bottom-right";
