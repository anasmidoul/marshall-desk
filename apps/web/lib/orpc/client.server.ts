// Registers the server-side oRPC client: procedures called in-process (no HTTP
// hop) with the same middleware as /api/rpc and the real Neon Auth session.
// Loaded only from instrumentation.ts `register()`, never from a module that
// client components import.
import { createRouterClient } from "@orpc/server";
import { after } from "next/server";

import { getServerSession } from "@/lib/auth/session";
import type { InitialContext } from "@/server/context";
import { envPublisher } from "@/server/realtime/publish";
import { router } from "@/server/router";
import { avatarStorage, knowledgeStorage } from "@/server/storage";
import { openAIQuestionGenerator } from "@/server/suggested-questions";

const context: InitialContext = {
  getSession: getServerSession,
  storage: avatarStorage,
  knowledgeStorage,
  publisher: envPublisher,
  suggestQuestions: openAIQuestionGenerator,
  defer: (task) => {
    // after() works in Server Components but throws outside a request scope;
    // there, publish without waiting rather than lose the events.
    try {
      after(task);
    } catch {
      void task();
    }
  },
};

globalThis.$client = createRouterClient(router, { context });
