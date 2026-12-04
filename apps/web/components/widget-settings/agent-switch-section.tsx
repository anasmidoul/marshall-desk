"use client";

import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

type AgentSwitchSectionProps = {
  agentEnabled: boolean;
  /** At least one knowledge source is Ready. */
  hasReadySource: boolean;
  onAgentEnabledChange: (enabled: boolean) => void;
};

/** The agent on/off switch, beside the page title. */
export function AgentSwitchSection({
  agentEnabled,
  hasReadySource,
  onAgentEnabledChange,
}: AgentSwitchSectionProps) {
  const on = agentEnabled && hasReadySource;
  const { title, hint } = !agentEnabled
    ? { title: "Agent is off", hint: "Visitors reach you directly." }
    : hasReadySource
      ? { title: "Agent is on", hint: "It answers from your knowledge base." }
      : {
          title: "Agent is waiting",
          hint: "It turns on once a source is Ready.",
        };

  return (
    <Card size="sm" className="flex-row items-center gap-3 px-4">
      <span
        aria-hidden
        className={cn(
          "size-2 shrink-0 rounded-full",
          on
            ? "bg-online"
            : agentEnabled
              ? "border-2 border-primary"
              : "bg-muted-foreground/50",
        )}
      />
      <div className="flex min-w-0 flex-1 flex-col" aria-live="polite">
        <p id="agent-switch-label" className="font-medium">
          {title}
        </p>
        <p id="agent-switch-hint" className="text-xs text-muted-foreground">
          {hint}
        </p>
      </div>
      <Switch
        checked={agentEnabled}
        onCheckedChange={onAgentEnabledChange}
        aria-label="Agent"
        aria-describedby="agent-switch-hint"
        className="ml-2"
      />
    </Card>
  );
}
