import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    environment: "node",
    env: { LURK_DB: "memory", LLM_PROVIDER: "fake", LLM_CACHE: "off", LURK_QUIET: "1" },
    include: ["src/**/*.test.ts"],
    // The first test in a file starts an in-memory Postgres (PGlite); allow for a busy machine.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
