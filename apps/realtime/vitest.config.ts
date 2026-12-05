import { defineConfig } from "vitest/config";

// Only src/authorize.ts is tested: partyserver imports `cloudflare:workers`,
// which doesn't load in Node.
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
  },
});
