import { defineConfig } from "playwright/test";

// The e2e files that send HTTP only run under vitest (vitest.config.ts).
export default defineConfig({
  testDir: "./e2e/browser",
  outputDir: "./e2e/browser/test-results",
  globalSetup: "./e2e/browser/global-setup.ts",
  forbidOnly: !!process.env.CI,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    viewport: { width: 1280, height: 900 },
    locale: "en-US",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
