import { Bot, Headset, UserRound } from "lucide-react";
import type { ReactNode } from "react";

/**
 * All landing-page copy lives here, so the composition stays copy-agnostic.
 * Every claim must be true of the product as specified in PRD.md: no invented
 * customers, logos or performance numbers.
 */

export const navLinks: { label: string; href: string; active?: boolean }[] = [
  { label: "Home", href: "/", active: true },
  { label: "Features", href: "#features" },
  { label: "How It Works", href: "#how-it-works" },
  { label: "FAQ", href: "#faq" },
];

/** The header's account link: Sign in when signed out, Dashboard when signed in. */
export const accountLinks = {
  signedOut: { label: "Sign in", href: "/auth/sign-in" },
  signedIn: { label: "Dashboard", href: "/dashboard" },
};

/** The three roles in every conversation (GLOSSARY.md): Agent, Owner, Visitor. */
export const trust: {
  avatars: { label: string; icon: ReactNode }[];
  text: string;
} = {
  avatars: [
    { label: "Agent", icon: <Bot aria-hidden strokeWidth={2.25} /> },
    { label: "Owner", icon: <Headset aria-hidden strokeWidth={2.25} /> },
    { label: "Visitor", icon: <UserRound aria-hidden strokeWidth={2.25} /> },
  ],
  text: "Agent + live chat in one widget",
};

export const headline = ["Stop Answering", "The Same Questions"] as const;

export const subhead =
  "Add one widget to your site. An agent answers your visitors from your own docs, day and night, and only hands you the conversations that need a person.";

export const cta = { label: "Start for free", href: "/dashboard" };

export type Stat = {
  glyph: string;
  target: number;
  suffix: string;
  decimals: number;
  label: string;
};

export const stats: Stat[] = [
  // PRD latency target: first streamed agent text in under 3 s.
  {
    glyph: "<",
    target: 3,
    suffix: "s",
    decimals: 0,
    label: "To the first agent reply",
  },
  // Grounded answers only: the agent answers from retrieved knowledge or hands off.
  {
    glyph: "%",
    target: 100,
    suffix: "%",
    decimals: 0,
    label: "Answers from your docs",
  },
  {
    glyph: "*",
    target: 24,
    suffix: "/7",
    decimals: 0,
    label: "Agent coverage",
  },
  // One script snippet installs the widget.
  {
    glyph: "#",
    target: 1,
    suffix: "",
    decimals: 0,
    label: "Script tag to install",
  },
];
