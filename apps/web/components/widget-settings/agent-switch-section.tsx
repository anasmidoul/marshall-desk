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

/**
 * The agent on/off switch: the first card of the settings column, so the
 * agent's state is the first thing the owner sees.
 */
export function AgentSwitchSection({
  agentEnabled,
  hasReadySource,
  onAgentEnabledChange,
}: AgentSwitchSectionProps) {
  const on = agentEnabled && hasReadySource;
  const { title, hint } = !agentEnabled
    ? {
        title: "Agent is off",
        hint: "New conversations go straight to you. Turn it on to answer visitors from your knowledge base.",
      }
    : hasReadySource
      ? {
          title: "Agent is on",
          hint: "It answers visitors from your knowledge base and hands over to you when it can't. Turn it off to reply yourself.",
        }
      : {
          title: "Agent is waiting",
          hint: "It turns on once a knowledge source is Ready. Until then, conversations go straight to you.",
        };

  return (
    <Card className="flex-row items-center gap-4 px-(--card-spacing)">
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
        <p
          id="agent-switch-hint"
          className="text-sm text-pretty text-muted-foreground"
        >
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
