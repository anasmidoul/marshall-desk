"use client";

import { useMemo } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { generatedAvatar } from "@/lib/avatar";
import { cn } from "@/lib/utils";

type WidgetAvatarProps = {
  /** The uploaded avatar; without one, a generated illustration is shown. */
  avatarUrl?: string | null;
  /** Seeds the generated avatar so it stays the same for a workspace. */
  seed: string;
  size?: "sm" | "default" | "lg";
  className?: string;
};

/**
 * The agent's avatar: the uploaded image, or a DiceBear avatar generated
 * locally in the widget color.
 */
export function WidgetAvatar({
  avatarUrl,
  seed,
  size = "default",
  className,
}: WidgetAvatarProps) {
  const generated = useMemo(
    () => generatedAvatar(seed, { tinted: true }),
    [seed],
  );

  return (
    <Avatar
      size={size}
      className={cn(!avatarUrl && "bg-agent-avatar", className)}
    >
      {/* A new key remounts the image so a replaced upload loads cleanly. */}
      <AvatarImage
        key={avatarUrl ?? generated}
        src={avatarUrl ?? generated}
        alt=""
      />
      <AvatarFallback className="bg-transparent" />
    </Avatar>
  );
}
