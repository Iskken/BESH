import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    environment: "node",
    env: { LURK_DB_PATH: ":memory:", LLM_PROVIDER: "fake", LLM_CACHE: "off", LURK_QUIET: "1" },
    include: ["src/**/*.test.ts"],
  },
});
