"use client";

import {
  createContext,
  use,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { WidgetColor } from "@/components/widget/types";

type DashboardAccent = {
  /** The workspace's saved widget color, once it changes after the first render. */
  save: (color: WidgetColor) => void;
  /** Shows an unsaved choice; null returns to the saved color. */
  preview: (color: WidgetColor | null) => void;
};

const AccentContext = createContext<DashboardAccent | null>(null);

/**
 * Colors the dashboard with the workspace's widget color (`data-accent`, see
 * globals.css). The wrapper covers the server render; the `<html>` attribute
 * covers portals (sheets, dialogs, menus) and is removed on leaving the
 * dashboard, so the landing and auth pages stay monochrome.
 *
 * `initialColor` is the saved color the layout read on the server, so every
 * dashboard page (the inbox too) renders in it from the first paint; widget
 * settings reports later changes through `save`.
 */
export function DashboardAccentProvider({
  initialColor,
  children,
}: {
  initialColor: WidgetColor;
  children: ReactNode;
}) {
  const [saved, setSaved] = useState<WidgetColor | null>(null);
  const [previewed, setPreviewed] = useState<WidgetColor | null>(null);
  const accent = previewed ?? saved ?? initialColor;

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.accent = accent;
    return () => {
      delete root.dataset.accent;
    };
  }, [accent]);

  const value = useMemo(() => ({ save: setSaved, preview: setPreviewed }), []);

  return (
    <AccentContext value={value}>
      <div data-accent={accent} className="contents">
        {children}
      </div>
    </AccentContext>
  );
}

export function useDashboardAccent() {
  const accent = use(AccentContext);
  if (!accent) {
    throw new Error("useDashboardAccent needs <DashboardAccentProvider>.");
  }
  return accent;
}
