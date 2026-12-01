import { MessageCircle } from "lucide-react";
import Link from "next/link";

/** Circular brand mark: white disc, black glyph at 72% of the disc. Placeholder until a real logo exists. */
export function BrandMark() {
  return (
    <Link
      href="/"
      aria-label="MarshallDesk home"
      className="grid size-12 shrink-0 place-items-center rounded-full bg-ink-foreground text-ink shadow-nav transition-transform duration-300 hover:scale-[1.04] tablet:size-[clamp(40px,4.4vw,46px)]"
    >
      <MessageCircle aria-hidden strokeWidth={2.25} className="size-[58%]" />
    </Link>
  );
}
