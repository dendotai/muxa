import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const dir = (name: string) => fileURLToPath(new URL(`./${name}/`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\//, replacement: dir("src") },
      { find: /^@tests\//, replacement: dir("tests") },
    ],
  },
  test: {
    name: "muxa",
    include: ["tests/**/*.test.ts", "src/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    setupFiles: [
      "tests/wait-for-coverage-files.ts",
      "tests/delete-temp-dirs.ts",
      "tests/own-state-dir.ts",
    ],
    // Each worker keeps its module cache across files: the fastest setting that passed every run
    isolate: false,
    // Test mode prints what muxa would start in place of starting dekit
    env: { MUXA_TEST_MODE: "true" },
  },
});
