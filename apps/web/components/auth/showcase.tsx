import { BookOpen, ShieldCheck, UserRound } from "lucide-react";

import { BackgroundVideo } from "@/components/brand/background-video";
import { TrustRow } from "@/components/landing/trust-row";

// Claims must be true of the product as specified in PRD.md.
const trust = {
  avatars: [
    { label: "Knowledge base", icon: <BookOpen aria-hidden /> },
    { label: "Grounded answers", icon: <ShieldCheck aria-hidden /> },
    { label: "Owner", icon: <UserRound aria-hidden /> },
  ],
  text: "Answers only from your knowledge base",
};
const headline = ["An agent that", "knows its limits"];
const subhead =
  "It answers from your knowledge base, declines what's off-topic, and hands off to you when it isn't sure.";

/**
 * The marketing half of the auth layout: video with the trust row, a two-line
 * display headline and a subline, bottom left. Shown from `lg`.
 */
export function AuthShowcase() {
  return (
    <aside className="hidden min-h-0 p-3 lg:block">
      <div className="relative flex h-full flex-col items-start justify-end overflow-hidden rounded-xl bg-ink p-10 text-ink-foreground">
        <BackgroundVideo mode="lg-only" />
        <div className="relative z-1 flex flex-col items-start">
          <TrustRow content={trust} className="mb-6" />
          <p className="font-display text-[clamp(32px,3.3vw,52px)] leading-[1.12] tracking-[-0.04em] text-shadow-headline">
            {headline.map((line, index) => (
              <span
                key={line}
                className="block animate-headline-fade whitespace-nowrap motion-reduce:animate-none"
                style={{ animationDelay: index === 0 ? "0.12s" : "0.3s" }}
              >
                {line}
              </span>
            ))}
          </p>
          <p
            className="mt-4 max-w-105 animate-reveal text-base leading-[1.55] text-ink-subtle/80 text-shadow-body motion-reduce:animate-none"
            style={{ animationDelay: "0.28s" }}
          >
            {subhead}
          </p>
        </div>
      </div>
    </aside>
  );
}
