"use client";

import { useMemo } from "react";

import { useAgent, useOwner } from "@/components/inbox/agent-context";
import type { Visitor } from "@/components/inbox/model";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { generatedAvatar } from "@/lib/avatar";
import { cn } from "@/lib/utils";

type Size = "sm" | "default" | "lg";

function GeneratedAvatar({
  seed,
  fallback,
  size,
  className,
  photo = null,
  tinted = false,
}: {
  seed: string;
  fallback: string;
  size: Size;
  className?: string;
  /** An uploaded or provider photo; replaces the generated avatar. */
  photo?: string | null;
  /** Colored by the dashboard accent: the agent. */
  tinted?: boolean;
}) {
  // Generated locally (TECH-STACK: DiceBear), no external requests.
  const generated = useMemo(
    () => generatedAvatar(seed, { tinted }),
    [seed, tinted],
  );
  const tint = tinted && !photo;
  return (
    <Avatar size={size} className={cn(tint && "bg-agent-avatar", className)}>
      <AvatarImage
        key={photo ?? generated}
        src={photo ?? generated}
        alt=""
        referrerPolicy="no-referrer"
      />
      <AvatarFallback className={cn(tint && "bg-transparent")}>
        {fallback}
      </AvatarFallback>
    </Avatar>
  );
}

/** The agent under its configured avatar, or the generated one. */
export function AgentAvatar({ size = "default" }: { size?: Size }) {
  const agent = useAgent();
  return (
    <GeneratedAvatar
      seed={agent.avatarSeed}
      photo={agent.avatarUrl}
      fallback={agent.name.charAt(0)}
      size={size}
      tinted
    />
  );
}

/** The owner: their photo, or an avatar generated from their name (PRD). */
export function OwnerAvatar({ size = "default" }: { size?: Size }) {
  const owner = useOwner();
  return (
    <GeneratedAvatar
      seed={owner.avatarSeed}
      photo={owner.image}
      fallback={owner.firstName.charAt(0)}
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
      fallback={(visitor.city ?? "V").charAt(0)}
      size={size}
      className={className}
    />
  );
}
