"use client";

import { createContext, use, type ReactNode } from "react";

import type { AgentProfile } from "@/components/inbox/mock-data";

const AgentContext = createContext<AgentProfile | null>(null);

/** Provides the workspace's agent (name, avatar, on/off) to the inbox. */
export function AgentProvider({
  agent,
  children,
}: {
  agent: AgentProfile;
  children: ReactNode;
}) {
  return <AgentContext value={agent}>{children}</AgentContext>;
}

export function useAgent() {
  const agent = use(AgentContext);
  if (!agent) throw new Error("useAgent must be used inside <AgentProvider>.");
  return agent;
}
