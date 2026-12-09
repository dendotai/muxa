import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "packages/muxa",
      {
        test: {
          name: "web",
          include: ["apps/web/src/**/*.test.ts"],
          // Write the generated modules that the highlighter and the preview read.
          globalSetup: [
            "apps/web/scripts/build-time-tokens.ts",
            "apps/web/scripts/build-time-app.ts",
          ],
        },
      },
      {
        test: {
          name: "repo",
          include: ["checks/**/*.test.mjs", "maintenance/**/*.test.mjs", "release/**/*.test.mjs"],
        },
      },
    ],
    coverage: {
      provider: "v8",
      // The integration tests start the built muxa. Its dist/index.js is read, then its source
      // map turns it into src/ files, and the include filter runs again after that
      include: ["packages/muxa/src/**", "packages/muxa/dist/index.js"],
      excludeAfterRemap: true,
      autoAttachSubprocess: true,
      reporter: ["text", "lcov"],
    },
  },
});
