import Link from "next/link";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { cta, headline, subhead, trust } from "./content";

// Lift on hover per avatar position (outer two lift less than the middle one).
const avatarLift = [
  "hover:-translate-y-0.5",
  "hover:-translate-y-1",
  "hover:-translate-y-0.5",
];
const avatarLayer = ["z-1", "z-2", "z-4"];

export function Hero() {
  return (
    <section className="relative z-1 flex w-full max-w-225 flex-1 flex-col items-center justify-center text-center">
      <div
        className="mb-[clamp(16px,2.5vh,26px)] inline-flex animate-reveal items-center [--trust-size:clamp(36px,4.5vw,42px)] motion-reduce:animate-none max-[420px]:[--trust-size:34px] [@media(max-height:700px)]:mb-3"
        style={{ animationDelay: "0.05s" }}
      >
        {trust.avatars.map((avatar, index) => (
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
          {trust.text}
        </Badge>
      </div>

      <h1 className="font-display text-[clamp(30px,9vw,46px)] leading-[1.05] font-normal tracking-[-0.03em] text-ink-foreground text-shadow-headline max-[420px]:leading-[1.04] max-[420px]:tracking-[-0.04em] tablet:text-[clamp(28px,6.2vw,80px)] tablet:leading-[1.12] tablet:tracking-[-0.04em]">
        {headline.map((line, index) => (
          <span
            key={line}
            className="block animate-headline-fade overflow-hidden whitespace-nowrap motion-reduce:animate-none"
            style={{ animationDelay: index === 0 ? "0.12s" : "0.3s" }}
          >
            {line}
          </span>
        ))}
      </h1>

      <p
        className="mt-[clamp(14px,2.2vh,22px)] max-w-[min(500px,92%)] animate-reveal text-[clamp(calc(13.5px_+_2pt),calc(1.55vw_+_2pt),calc(16.5px_+_2pt))] leading-[1.55] text-ink-subtle/80 text-shadow-body motion-reduce:animate-none [@media(max-height:700px)]:mt-2.5"
        style={{ animationDelay: "0.28s" }}
      >
        {subhead}
      </p>

      <Link
        href={cta.href}
        className={cn(
          buttonVariants({ variant: "glow", size: "cta" }),
          "mt-[clamp(20px,3.4vh,34px)] animate-reveal-pulse motion-reduce:animate-none [@media(max-height:700px)]:mt-4",
        )}
        style={{ animationDelay: "0.4s" }}
      >
        {cta.label}
      </Link>
    </section>
  );
}
