import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
// biome-ignore lint/style/noRestrictedImports: the rule is for muxa's modules, and this directory has no index.ts
import { failOnWarnings, TEST_TIMEOUT_MS } from "../../checks/tests/unit-tests.ts";

const dir = (name: string) => fileURLToPath(new URL(`./${name}/`, import.meta.url));

const warnings = failOnWarnings();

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
    ...warnings,
    setupFiles: [
      ...warnings.setupFiles,
      "tests/wait-for-coverage-files.ts",
      "tests/own-state-dir.ts",
    ],
    testTimeout: TEST_TIMEOUT_MS,
    // Each worker keeps its module cache across files: the fastest setting that passed every run
    isolate: false,
    // Test mode prints what muxa would start in place of starting dekit
    env: { MUXA_TEST_MODE: "1" },
  },
});
