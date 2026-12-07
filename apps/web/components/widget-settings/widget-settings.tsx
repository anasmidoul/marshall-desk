"use client";

import {
  agentNameSchema,
  greetingSchema,
  type UpdateWidgetSettingsInput,
  type WidgetSettingsData,
} from "@marshal-desk/contract";
import {
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { EyeIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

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
import { client, orpc } from "@/lib/orpc/client";

import { AgentSwitchSection } from "./agent-switch-section";
import { AppearanceSection } from "./appearance-section";
import { revertFields } from "./autosave-queue";
import { DomainsSection } from "./domains-section";
import { InstallSection } from "./install-section";
import { KnowledgeSection } from "./knowledge-section";
import { MessagesSection } from "./messages-section";
import { SaveStatus } from "./save-status";
import { SetupChecklist } from "./setup-checklist";
import { useAutosave } from "./use-autosave";
import { useAvatarUpload } from "./use-avatar-upload";
import { useObjectUrl } from "./use-object-url";
import { WidgetPreview, type WidgetPreviewProps } from "./widget-preview";

/** The autosaved fields, as the owner is editing them (text untrimmed). */
type Values = Required<UpdateWidgetSettingsInput>;

const pickValues = (settings: WidgetSettingsData): Values => ({
  agentName: settings.agentName,
  greeting: settings.greeting,
  color: settings.color,
  position: settings.position,
  agentEnabled: settings.agentEnabled,
});

/** The first problem with a text value, or undefined when it can be saved. */
function textError(schema: typeof agentNameSchema, value: string) {
  const result = schema.safeParse(value);
  return result.success ? undefined : result.error.issues[0]?.message;
}

/**
 * The widget settings page (dashboard Home). Every setting saves itself:
 * appearance, agent and greeting autosave (text after a pause, choices at
 * once); allowed domains and the avatar save as their own requests. The
 * `settings.get` cache holds what was last sent, so the dashboard accent and
 * other readers follow along; a save that fails goes back to the last
 * confirmed value there, while the form keeps what the owner chose. Each
 * response writes only the fields its request saved, so no response undoes
 * another. Knowledge sources and suggested questions save as their own
 * requests.
 */
export function WidgetSettings() {
  const queryClient = useQueryClient();
  const settingsKey = orpc.dashboard.settings.get.queryKey();
  const { data: workspace } = useSuspenseQuery(
    orpc.dashboard.workspace.get.queryOptions(),
  );
  const { data: settings } = useSuspenseQuery(
    orpc.dashboard.settings.get.queryOptions(),
  );

  // Local values drive the form and the preview instantly; the cache follows
  // as edits are sent.
  const [values, setValues] = useState(() => pickValues(settings));
  const { data: sources } = useSuspenseQuery(
    orpc.dashboard.knowledge.list.queryOptions(),
  );
  const previewSheet = useRef<HTMLDivElement>(null);
  // Mock: copying the snippet stands in for the widget's first load on a site.
  const [snippetCopied, setSnippetCopied] = useState(false);

  // The autosaved fields as the server last confirmed them; a failed save
  // puts these back in the cache.
  const confirmed = useRef<Values>(pickValues(settings));

  /**
   * Merges fields into the cached settings. A `settings.get` still running
   * started before this write and would land after it with older values, so
   * it is cancelled first.
   */
  function patchCache(
    patch: (current: WidgetSettingsData) => Partial<WidgetSettingsData>,
  ) {
    void queryClient.cancelQueries({ queryKey: settingsKey });
    queryClient.setQueryData(settingsKey, (current) =>
      current ? { ...current, ...patch(current) } : current,
    );
  }

  const autosave = useAutosave<UpdateWidgetSettingsInput, WidgetSettingsData>({
    debounceMs: 800,
    send: (patch) => client.dashboard.settings.update(patch),
    // Optimistic: the cache shows exactly what is being sent.
    onSend: (patch) => patchCache(() => patch),
    // The saved fields, except those a newer patch (in flight or pending)
    // is still changing, so no response undoes a newer edit.
    onSuccess: (saved) => {
      confirmed.current = pickValues(saved);
      patchCache(() => ({
        ...pickValues(saved),
        ...autosave.outstanding(),
      }));
    },
    // The failed fields (now pending again) go back to their saved values.
    onError: () =>
      patchCache((current) =>
        revertFields(current, confirmed.current, autosave.outstanding()),
      ),
  });

  const avatar = useAvatarUpload(({ avatarUrl }) =>
    patchCache(() => ({ avatarUrl })),
  );
  const localAvatarUrl = useObjectUrl(
    avatar.state.status === "uploading" ? avatar.state.file : null,
  );
  const avatarUrl = localAvatarUrl ?? settings.avatarUrl;

  // The widget color is also the dashboard's accent: the saved (sent) color,
  // and while this page is open, the one being chosen.
  const accent = useDashboardAccent();
  useLayoutEffect(() => accent.save(settings.color), [accent, settings.color]);
  useLayoutEffect(() => {
    accent.preview(values.color);
    return () => accent.preview(null);
  }, [accent, values.color]);

  // "Agent on" also needs a Ready source; the list updates live as sources finish.
  const hasReadySource = sources.some((source) => source.status === "ready");

  // Suggested questions follow the Ready sources: when that set changes, the
  // next read regenerates them (the server compares a fingerprint).
  const suggested = useQuery(
    orpc.dashboard.suggestedQuestions.get.queryOptions(),
  );
  const readySignature = sources
    .filter((source) => source.status === "ready")
    .map((source) => `${source.id}:${source.updatedAt}`)
    .sort()
    .join(",");
  const lastReadySignature = useRef(readySignature);
  useEffect(() => {
    if (lastReadySignature.current === readySignature) return;
    lastReadySignature.current = readySignature;
    void queryClient.invalidateQueries({
      queryKey: orpc.dashboard.suggestedQuestions.get.queryKey(),
    });
  }, [queryClient, readySignature]);
  const agentOn = values.agentEnabled && hasReadySource;
  const errors = {
    agentName: textError(agentNameSchema, values.agentName),
    greeting: textError(greetingSchema, values.greeting),
  };

  /** Text: saved after a pause, and only while valid. */
  function editText(field: "agentName" | "greeting", value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    const result = (
      field === "agentName" ? agentNameSchema : greetingSchema
    ).safeParse(value);
    if (result.success) autosave.queue({ [field]: result.data });
    else autosave.discard(field);
  }

  /** Choices: saved at once. */
  function editChoice(
    patch: Partial<Pick<Values, "color" | "position" | "agentEnabled">>,
  ) {
    setValues((current) => ({ ...current, ...patch }));
    autosave.queue(patch, { immediate: true });
  }

  const preview: WidgetPreviewProps = {
    color: values.color,
    position: values.position,
    // While a text field is invalid, the preview keeps the last saved text.
    agentName: errors.agentName ? settings.agentName : values.agentName.trim(),
    avatarUrl,
    avatarSeed: settings.widgetKey,
    workspaceName: workspace.name,
    greeting: errors.greeting ? settings.greeting : values.greeting.trim(),
    suggestedQuestions: suggested.data?.questions ?? [],
    agentOn,
    domain: settings.allowedDomains[0],
  };

  return (
    <div className="@container/settings mx-auto flex w-full max-w-440 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex max-w-xl min-w-0 flex-col gap-1">
          <Eyebrow>Settings</Eyebrow>
          <h2 className="text-2xl font-semibold tracking-tight">Widget</h2>
          <p className="text-sm text-pretty text-muted-foreground">
            Choose how the widget looks and behaves on your website. Changes
            save as you go.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SaveStatus status={autosave.status} onRetry={autosave.retry} />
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
            done: settings.allowedDomains.length > 0,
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
          <AgentSwitchSection
            agentEnabled={values.agentEnabled}
            hasReadySource={hasReadySource}
            onAgentEnabledChange={(agentEnabled) =>
              editChoice({ agentEnabled })
            }
          />
          <AppearanceSection
            agentName={values.agentName}
            agentNameError={errors.agentName}
            avatarUrl={avatarUrl}
            hasSavedAvatar={settings.avatarUrl !== null}
            avatarUpload={avatar.state}
            avatarSeed={settings.widgetKey}
            color={values.color}
            position={values.position}
            onAgentNameChange={(agentName) => editText("agentName", agentName)}
            onAvatarPick={avatar.pick}
            onAvatarRemove={avatar.remove}
            onAvatarRetry={avatar.retry}
            onColorChange={(color) => editChoice({ color })}
            onPositionChange={(position) => editChoice({ position })}
          />
          <MessagesSection
            greeting={values.greeting}
            greetingError={errors.greeting}
            onGreetingChange={(greeting) => editText("greeting", greeting)}
            hasReadySource={hasReadySource}
          />
          <KnowledgeSection />
          <DomainsSection
            domains={settings.allowedDomains}
            onSaved={({ allowedDomains }) =>
              patchCache(() => ({ allowedDomains }))
            }
          />
          <InstallSection
            widgetKey={settings.widgetKey}
            onCopy={() => setSnippetCopied(true)}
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
