import { defineConfig } from "vitest/config";

// The site's own plugins stay out: the e2e test builds the site with `bun run build` and checks it over HTTP
export default defineConfig({
  test: { include: ["e2e/**/*.test.ts"] },
});
