"use client";

import { useMemo } from "react";

import { useAgent } from "@/components/inbox/agent-context";
import { MOCK_OWNER, type Visitor } from "@/components/inbox/mock-data";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { generatedAvatar } from "@/lib/avatar";
import { cn } from "@/lib/utils";

type Size = "sm" | "default" | "lg";

function GeneratedAvatar({
  seed,
  fallback,
  size,
  className,
  tinted = false,
}: {
  seed: string;
  fallback: string;
  size: Size;
  className?: string;
  /** Colored by the dashboard accent: the agent. */
  tinted?: boolean;
}) {
  // Generated locally (TECH-STACK: DiceBear), no external requests.
  const src = useMemo(() => generatedAvatar(seed, { tinted }), [seed, tinted]);
  return (
    <Avatar size={size} className={cn(tinted && "bg-agent-avatar", className)}>
      <AvatarImage src={src} alt="" />
      <AvatarFallback className={cn(tinted && "bg-transparent")}>
        {fallback}
      </AvatarFallback>
    </Avatar>
  );
}

/** The agent under its configured avatar. */
export function AgentAvatar({ size = "default" }: { size?: Size }) {
  const agent = useAgent();
  return (
    <GeneratedAvatar
      seed={agent.avatarSeed}
      fallback={agent.name.charAt(0)}
      size={size}
      tinted
    />
  );
}

/** The owner: their photo, or an avatar generated from their first name (PRD). */
export function OwnerAvatar({ size = "default" }: { size?: Size }) {
  return (
    <GeneratedAvatar
      seed={MOCK_OWNER.avatarSeed}
      fallback={MOCK_OWNER.firstName.charAt(0)}
      size={size}
    />
  );
}

/** Visitors are anonymous: a generated avatar tells them apart. */
export function VisitorAvatar({
  visitor,
  size = "default",
  className,
}: {
  visitor: Visitor;
  size?: Size;
  className?: string;
}) {
  return (
    <GeneratedAvatar
      seed={visitor.id}
      fallback={visitor.city.charAt(0)}
      size={size}
      className={className}
    />
  );
}
