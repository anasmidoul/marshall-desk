import type { Metadata } from "next";
import { Geist_Pixel } from "next/font/google";

import { BackgroundVideo } from "@/components/landing/background-video";
import { stats } from "@/components/landing/content";
import { Hero } from "@/components/landing/hero";
import { SiteHeader } from "@/components/landing/site-header";
import { Stats } from "@/components/landing/stats";
import { cn } from "@/lib/utils";

// Display face for the headline and stat glyphs.
const geistPixel = Geist_Pixel({
  subsets: ["latin"],
  variable: "--font-geist-pixel",
});

export const metadata: Metadata = {
  title: "MarshallDesk: Stop Answering The Same Questions",
  description:
    "One chat widget for your website. An agent answers your visitors from your own docs around the clock, and only hands you the conversations that need a person.",
};

export default function HomePage() {
  return (
    <main
      className={cn(
        geistPixel.variable,
        "relative flex h-dvh flex-col items-center overflow-hidden bg-ink px-[clamp(14px,3vw,32px)] py-[clamp(16px,2.4vh,28px)] text-ink-foreground",
      )}
    >
      <BackgroundVideo />
      <SiteHeader />
      <Hero />
      <Stats items={stats} />
    </main>
  );
}
