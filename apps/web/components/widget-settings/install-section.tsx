"use client";

import { CheckIcon, CopyIcon, FileCodeIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

import { CodeBlock } from "./code-block";
import { MOCK_WIDGET_SCRIPT_URL } from "./mock-data";
import { SettingsSection } from "./settings-section";

type InstallSectionProps = {
  widgetKey: string;
  /** Called after the snippet is copied. */
  onCopy?: () => void;
};

export function InstallSection({ widgetKey, onCopy }: InstallSectionProps) {
  const snippet = `<script
  src="${MOCK_WIDGET_SCRIPT_URL}"
  data-widget="${widgetKey}"
  async
></script>`;
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (status === "idle") return;
    const timer = setTimeout(() => setStatus("idle"), 2000);
    return () => clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet);
      setStatus("copied");
      onCopy?.();
    } catch {
      setStatus("failed");
    }
  }

  return (
    <SettingsSection
      id="widget-install"
      title="Install"
      titleId="widget-install-title"
      description="Paste this before the closing </body> tag on every page where the widget should appear."
    >
      <div className="flex items-center justify-between gap-3 border-b py-2 pr-2 pl-(--card-spacing)">
        <span className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
          <FileCodeIcon aria-hidden className="size-4 text-primary-text" />
          index.html
        </span>
        <Button variant="outline" size="lg" onClick={copy}>
          {status === "copied" ? (
            <CheckIcon data-icon="inline-start" />
          ) : (
            <CopyIcon data-icon="inline-start" />
          )}
          {status === "copied" ? "Copied" : "Copy snippet"}
        </Button>
      </div>
      <CodeBlock code={snippet} />
      <p
        aria-live="polite"
        className="border-t px-(--card-spacing) py-2 text-xs text-muted-foreground empty:hidden"
      >
        {status === "copied"
          ? "Snippet copied to your clipboard."
          : status === "failed"
            ? "Couldn't copy. Select the snippet and copy it yourself."
            : ""}
      </p>
    </SettingsSection>
  );
}
