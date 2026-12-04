"use client";

import { useSuspenseQuery } from "@tanstack/react-query";
import { EyeIcon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useDashboardAccent } from "@/components/dashboard/accent-provider";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { orpc } from "@/lib/orpc/client";

import { AgentSwitchSection } from "./agent-switch-section";
import { AppearanceSection } from "./appearance-section";
import { DomainsSection } from "./domains-section";
import { InstallSection } from "./install-section";
import { KnowledgeSection } from "./knowledge-section";
import {
  defaultWidgetSettings,
  MOCK_ALLOWED_DOMAINS,
  MOCK_SUGGESTED_QUESTIONS,
  MOCK_WIDGET_KEY,
  mockKnowledgeSources,
  type WidgetSettings as WidgetSettingsValues,
} from "./mock-data";
import { SaveBar } from "./save-bar";
import { SetupChecklist } from "./setup-checklist";
import { useObjectUrl } from "./use-object-url";
import { WidgetPreview, type WidgetPreviewProps } from "./widget-preview";

const FIELDS = [
  "color",
  "position",
  "agentEnabled",
  "agentName",
  "avatar",
  "greeting",
] as const satisfies (keyof WidgetSettingsValues)[];

/**
 * The widget settings page (dashboard Home). Appearance, agent and greeting
 * are a draft saved with the save bar; knowledge sources and allowed domains
 * apply right away. Reads the workspace with `useSuspenseQuery`: a failed
 * load throws to `app/dashboard/error.tsx`. Everything else is mock data.
 */
export function WidgetSettings() {
  const { data: workspace } = useSuspenseQuery(
    orpc.dashboard.workspace.get.queryOptions(),
  );

  const [saved, setSaved] = useState(() =>
    defaultWidgetSettings(workspace.name),
  );
  const [draft, setDraft] = useState(saved);
  const [justSaved, setJustSaved] = useState(false);
  const [sources, setSources] = useState(mockKnowledgeSources);
  const [domains, setDomains] = useState(MOCK_ALLOWED_DOMAINS);
  const previewSheet = useRef<HTMLDivElement>(null);
  // Mock: copying the snippet stands in for the widget's first load on a site.
  const [snippetCopied, setSnippetCopied] = useState(false);
  const avatarUrl = useObjectUrl(draft.avatar);

  // The widget color is also the dashboard's accent. An unsaved choice shows
  // while this page is open; leaving it returns to the saved color.
  const accent = useDashboardAccent();
  useLayoutEffect(() => accent.save(saved.color), [accent, saved.color]);
  useLayoutEffect(() => {
    accent.preview(draft.color);
    return () => accent.preview(null);
  }, [accent, draft.color]);

  const hasReadySource = sources.some((source) => source.status === "ready");
  const agentOn = draft.agentEnabled && hasReadySource;
  const dirty = FIELDS.some((field) => draft[field] !== saved[field]);
  const errors = {
    agentName: draft.agentName.trim() ? undefined : "Give your agent a name.",
    greeting: draft.greeting.trim() ? undefined : "Write a greeting.",
  };
  const canSave = !errors.agentName && !errors.greeting;

  const update = (patch: Partial<WidgetSettingsValues>) =>
    setDraft((current) => ({ ...current, ...patch }));

  const save = useCallback(() => {
    if (!canSave) return;
    const next = {
      ...draft,
      agentName: draft.agentName.trim(),
      greeting: draft.greeting.trim(),
    };
    setSaved(next);
    setDraft(next);
    setJustSaved(true);
  }, [canSave, draft]);

  useEffect(() => {
    if (!justSaved) return;
    const timer = setTimeout(() => setJustSaved(false), 2500);
    return () => clearTimeout(timer);
  }, [justSaved]);

  // Cmd/Ctrl+S saves while there are changes.
  useEffect(() => {
    if (!dirty) return;
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        save();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dirty, save]);

  const preview: WidgetPreviewProps = {
    color: draft.color,
    position: draft.position,
    agentName: draft.agentName.trim() || saved.agentName,
    avatarUrl,
    avatarSeed: workspace.id,
    workspaceName: workspace.name,
    greeting: draft.greeting.trim() || saved.greeting,
    suggestedQuestions: MOCK_SUGGESTED_QUESTIONS,
    agentOn,
    domain: domains[0],
  };

  return (
    <div className="@container/settings mx-auto flex w-full max-w-440 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex max-w-xl min-w-0 flex-col gap-1">
          <Eyebrow>Settings</Eyebrow>
          <h2 className="text-2xl font-semibold tracking-tight">Widget</h2>
          <p className="text-sm text-pretty text-muted-foreground">
            Choose how the widget looks and behaves on your website. The preview
            updates as you go.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Sheet>
            <SheetTrigger
              render={
                <Button
                  variant="outline"
                  size="lg"
                  className="@4xl/settings:hidden"
                />
              }
            >
              <EyeIcon data-icon="inline-start" />
              Preview
            </SheetTrigger>
            <SheetContent
              ref={previewSheet}
              // Not a control inside the preview, which is first in tab order.
              initialFocus={previewSheet}
              side="bottom"
              // From `sm` the sheet is only as wide as the preview, centered.
              className="rounded-t-2xl data-[side=bottom]:h-[92svh] sm:mx-auto sm:max-w-md sm:border-x"
            >
              <SheetHeader className="pb-0">
                <SheetTitle>Preview</SheetTitle>
                <SheetDescription>
                  What visitors see on your site.
                </SheetDescription>
              </SheetHeader>
              <WidgetPreview
                {...preview}
                heading={false}
                className="mx-4 mb-4 flex-1"
              />
            </SheetContent>
          </Sheet>
          <AgentSwitchSection
            agentEnabled={draft.agentEnabled}
            hasReadySource={hasReadySource}
            onAgentEnabledChange={(agentEnabled) => update({ agentEnabled })}
          />
        </div>
      </div>

      <SetupChecklist
        steps={[
          {
            label: "Add a source",
            hint: "Teach your agent what you know.",
            done: sources.length > 0,
            target: "widget-knowledge",
          },
          {
            label: "Add an allowed domain",
            hint: "Choose where the widget loads.",
            done: domains.length > 0,
            target: "widget-domains",
          },
          {
            label: "Install the snippet",
            hint: "Paste it into your site.",
            done: snippetCopied,
            target: "widget-install",
          },
        ]}
      />

      {/* The preview keeps one width (the widget never grows); the settings take the rest. */}
      <div className="grid gap-6 @4xl/settings:grid-cols-[minmax(0,1fr)_25rem] @4xl/settings:items-start">
        <div className="flex min-w-0 flex-col gap-8">
          <AppearanceSection
            agentName={draft.agentName}
            agentNameError={errors.agentName}
            avatarUrl={avatarUrl}
            avatarSeed={workspace.id}
            color={draft.color}
            position={draft.position}
            greeting={draft.greeting}
            greetingError={errors.greeting}
            onAgentNameChange={(agentName) => update({ agentName })}
            onAvatarChange={(avatar) => update({ avatar })}
            onColorChange={(color) => update({ color })}
            onPositionChange={(position) => update({ position })}
            onGreetingChange={(greeting) => update({ greeting })}
          />
          <KnowledgeSection sources={sources} onSourcesChange={setSources} />
          <DomainsSection domains={domains} onDomainsChange={setDomains} />
          <InstallSection
            widgetKey={MOCK_WIDGET_KEY}
            onCopy={() => setSnippetCopied(true)}
          />
          <SaveBar
            dirty={dirty}
            justSaved={justSaved}
            canSave={canSave}
            onDiscard={() => setDraft(saved)}
            onSave={save}
          />
        </div>

        <aside
          aria-label="Preview"
          className="sticky top-6 hidden @4xl/settings:block"
        >
          <WidgetPreview
            {...preview}
            className="h-[calc(100svh-7rem)] max-h-190 min-h-150"
          />
        </aside>
      </div>
    </div>
  );
}
