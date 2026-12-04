"use client";

import { useLayoutEffect } from "react";

/**
 * The widget is light in v1, but the root layout's next-themes provider
 * follows the OS (or the dashboard's saved choice, which shares this
 * origin's storage) and may put `.dark` on <html>. Undo it for the embed and
 * keep undoing it, without touching the saved preference. color-scheme is
 * pinned by the embed layout's stylesheet: a dark scheme would make browsers
 * paint the iframe opaque over the host page.
 */
export function EmbedLightTheme() {
  useLayoutEffect(() => {
    const html = document.documentElement;
    const apply = () => {
      if (html.classList.contains("dark")) html.classList.remove("dark");
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(html, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return null;
}
