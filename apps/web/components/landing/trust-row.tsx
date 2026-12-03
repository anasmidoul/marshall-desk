import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

import { trust } from "./content";

type TrustRowProps = {
  /** Avatars and pill text; the landing page's by default. */
  content?: typeof trust;
  className?: string;
};

// Lift on hover per avatar position (outer two lift less than the middle one).
const avatarLift = [
  "hover:-translate-y-0.5",
  "hover:-translate-y-1",
  "hover:-translate-y-0.5",
];
const avatarLayer = ["z-1", "z-2", "z-4"];

/** Three overlapping avatars and the trust pill. */
export function TrustRow({ content = trust, className }: TrustRowProps) {
  return (
    <div
      className={cn(
        "inline-flex animate-reveal items-center [--trust-size:clamp(36px,4.5vw,42px)] motion-reduce:animate-none max-[420px]:[--trust-size:34px]",
        className,
      )}
      style={{ animationDelay: "0.05s" }}
    >
      {content.avatars.map((avatar, index) => (
        <Avatar
          key={avatar.label}
          variant="ring"
          className={cn(
            "transition-transform duration-350",
            index > 0 && "-ml-[calc(var(--trust-size)*0.42)]",
            avatarLayer[index],
            avatarLift[index],
          )}
        >
          <AvatarFallback>
            {avatar.icon}
            <span className="sr-only">{avatar.label}</span>
          </AvatarFallback>
        </Avatar>
      ))}
      <Badge
        variant="pill"
        className="relative z-0 -ml-[calc(var(--trust-size)*0.42)] pl-[calc(var(--trust-size)*0.58)] max-tablet:text-xs"
      >
        {content.text}
      </Badge>
    </div>
  );
}
