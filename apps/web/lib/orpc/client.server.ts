// Registers the server-side oRPC client: procedures called in-process (no HTTP
// hop) with the same middleware as /api/rpc and the real Neon Auth session.
// Loaded only from instrumentation.ts `register()`, never from a module that
// client components import.
import { createRouterClient } from "@orpc/server";

import { getServerSession } from "@/lib/auth/session";
import type { InitialContext } from "@/server/context";
import { router } from "@/server/router";
import { avatarStorage } from "@/server/storage";

const context: InitialContext = {
  getSession: getServerSession,
  storage: avatarStorage,
};

globalThis.$client = createRouterClient(router, { context });
