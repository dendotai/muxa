import tailwindcss from "@tailwindcss/vite";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import {
  type Exception,
  failOnWarnings,
  TEST_TIMEOUT_MS,
  unitTests,
} from "./checks/tests/unit-tests.ts";

// The root directories whose scripts and tests run on their own, with no app or package around them
const SCRIPT_DIRECTORIES = ["checks", "maintenance", "release"];

const DOCS = `${import.meta.dirname}/apps/docs`;
const DOCS_BROWSER_TESTS = "src/**/*.browser.test.tsx";
// apps/docs/vitest.config.ts is the e2e test's, which builds the site; these are the app's unit tests
const docsAlias = [{ find: /^@\//, replacement: `${DOCS}/src/` }];

/** Code of the docs site that only connects parts, with the e2e test that covers it */
const connectsParts = (
  test: string,
  numbers: Pick<Exception, "lines" | "functions" | "branches">,
) => ({
  reason: "connects parts" as const,
  test: `apps/docs/e2e/${test}`,
  ...numbers,
});

const shared = unitTests({
  source: [
    ".claude/hooks/*.mjs",
    "packages/muxa/src/**/*.ts",
    "apps/docs/src/**/*.{ts,tsx}",
    "apps/docs/{scripts/*,base-path,content-pages,page-data}.ts",
    ...SCRIPT_DIRECTORIES.map((directory) => `${directory}/**/*.{mjs,ts}`),
  ],
  // The integration tests start the built muxa, so what they run is counted in its `src/`
  built: ["packages/muxa/dist/index.js"],
  // Helpers of screen.test.ts
  leftOut: ["apps/docs/src/real-muxa/**"],
  // The routes and what they load run only in the build of the site, which gives them its pages
  exceptions: {
    "apps/docs/scripts/readme-header.ts": connectsParts("site.test.ts", { lines: 6 }),
    "apps/docs/src/lib/agent-files.ts": connectsParts("site.test.ts", {
      lines: 5,
      functions: 2,
      branches: 2,
    }),
    "apps/docs/src/lib/source.ts": connectsParts("site.test.ts", {
      lines: 4,
      functions: 1,
      branches: 7,
    }),
    "apps/docs/src/router.tsx": connectsParts("browser/pages.spec.ts", { lines: 1, functions: 1 }),
    "apps/docs/src/routes/$.tsx": connectsParts("browser/pages.spec.ts", {
      lines: 14,
      functions: 5,
      branches: 14,
    }),
    "apps/docs/src/routes/__root.tsx": connectsParts("browser/pages.spec.ts", {
      lines: 3,
      functions: 2,
    }),
    "apps/docs/src/routes/api/search.ts": connectsParts("site.test.ts", { lines: 3, functions: 1 }),
  },
});

export default defineConfig({
  test: {
    ...shared,
    // The teardowns run in the opposite order, so the check after the run reads the developer's own home
    globalSetup: [
      "packages/muxa/tests/stop-runners-of-killed-runs.ts",
      ...shared.globalSetup,
      "packages/muxa/tests/clean-up-after-run.ts",
      "checks/tests/home-of-the-run.mjs",
    ],
    projects: [
      "packages/muxa",
      {
        resolve: { alias: docsAlias },
        test: {
          name: "docs",
          root: "apps/docs",
          include: ["src/**/*.test.{ts,tsx}", "*.test.ts"],
          exclude: [DOCS_BROWSER_TESTS],
          testTimeout: TEST_TIMEOUT_MS,
          ...failOnWarnings(),
          globalSetup: ["src/real-muxa/global-setup.ts"],
        },
      },
      {
        // The components measure the page, read the pointer and store the reader's pick, so they run in a real browser
        root: DOCS,
        base: "/muxa/docs/",
        plugins: [tailwindcss()],
        resolve: { alias: docsAlias },
        test: {
          name: "docs in Chromium",
          include: [DOCS_BROWSER_TESTS],
          testTimeout: TEST_TIMEOUT_MS,
          ...failOnWarnings(),
          globalSetup: ["src/real-muxa/global-setup.ts"],
          browser: {
            enabled: true,
            headless: true,
            // Without a window, Chromium on macOS draws on the processor; the graphics chip draws faster.
            provider: playwright({
              launchOptions: { args: process.platform === "darwin" ? ["--use-angle=metal"] : [] },
            }),
            instances: [{ browser: "chromium" }],
            screenshotFailures: false,
          },
        },
      },
      {
        test: {
          name: "repo",
          include: SCRIPT_DIRECTORIES.map((directory) => `${directory}/**/*.test.mjs`),
          testTimeout: TEST_TIMEOUT_MS,
          ...failOnWarnings(),
        },
      },
    ],
  },
});
