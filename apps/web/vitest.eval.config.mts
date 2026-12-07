// The agent evaluation (docs/eval/README.md): real OpenAI calls, run by hand
// with `pnpm --filter @marshal-desk/web eval:agent`. Never part of `test`.
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["evals/**/*.eval.ts"],
    // Loads DATABASE_URL and OPENAI_API_KEY from .env.local, like the tests.
    setupFiles: ["tests/setup.ts"],
    fileParallelism: false,
    // Show the per-case progress and the aggregate block on the console.
    silent: false,
    reporters: ["verbose"],
    // 35 cases × several sequential model calls.
    testTimeout: 60 * 60_000,
    hookTimeout: 5 * 60_000,
  },
});
