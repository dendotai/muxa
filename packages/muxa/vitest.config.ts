import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const folder = (name: string) => fileURLToPath(new URL(`./${name}/`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\//, replacement: folder("src") },
      { find: /^@tests\//, replacement: folder("tests") },
    ],
  },
  test: {
    name: "muxa",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    // Each worker keeps its module cache across files: the fastest setting that passed every run
    isolate: false,
    // Test mode prints what muxa would start in place of starting dekit
    env: { MUXA_TEST_MODE: "true" },
  },
});
