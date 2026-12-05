"use client";

import { createContext, use, type ReactNode } from "react";

import type { AgentProfile, OwnerProfile } from "@/components/inbox/model";

const AgentContext = createContext<AgentProfile | null>(null);
const OwnerContext = createContext<OwnerProfile | null>(null);

/** Provides the workspace's agent (name, avatar, on/off) and the signed-in owner to the inbox. */
export function AgentProvider({
  agent,
  owner,
  children,
}: {
  agent: AgentProfile;
  owner: OwnerProfile;
  children: ReactNode;
}) {
  return (
    <AgentContext value={agent}>
      <OwnerContext value={owner}>{children}</OwnerContext>
    </AgentContext>
  );
}

export function useAgent() {
  const agent = use(AgentContext);
  if (!agent) throw new Error("useAgent must be used inside <AgentProvider>.");
  return agent;
}

export function useOwner() {
  const owner = use(OwnerContext);
  if (!owner) throw new Error("useOwner must be used inside <AgentProvider>.");
  return owner;
}
