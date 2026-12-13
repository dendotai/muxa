import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "packages/muxa",
      {
        // apps/docs/vitest.config.ts is the e2e test's, which builds the site; these are the app's unit tests
        resolve: {
          alias: [{ find: /^@\//, replacement: `${import.meta.dirname}/apps/docs/src/` }],
        },
        test: {
          name: "docs",
          root: "apps/docs",
          include: ["src/**/*.test.ts"],
          globalSetup: ["src/real-muxa/global-setup.ts"],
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
