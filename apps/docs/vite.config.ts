import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import { defineConfig } from "vite";
import { failOnBuildWarning } from "../../checks/ci/fail-on-build-warning.ts";
import { basePath } from "./base-path.ts";
import { contentPages } from "./content-pages.ts";
import { pageData } from "./page-data.ts";
import { markdownCopyPath } from "./src/lib/markdown-links.ts";

export default defineConfig({
  base: `${basePath}/`,
  resolve: { tsconfigPaths: true },
  // The first page loads one file of 558 kB: React, the router, and Fumadocs with the Base UI components it draws. The limit stands just above it, so growth past it still warns.
  build: { chunkSizeWarningLimit: 575 },
  // The prerender step fetches this server's own URL. With `localhost`, Node tries ::1 and then 127.0.0.1, 500 ms
  // each, while the server listens on ::1 alone, so a build that keeps the process busy past that time fails with
  // ECONNREFUSED. One address leaves Node no second try.
  preview: { host: "127.0.0.1" },
  plugins: [
    fumadocsMdx(),
    pageData(),
    tailwindcss(),
    tanstackStart({
      prerender: {
        enabled: true,
        crawlLinks: true,
        // A link to a heading points at a page already prerendered.
        filter: ({ path }) => !path.includes("#"),
      },
      // No page links to the search index or to the files for agents, so crawling alone misses them.
      pages: [
        { path: "/api/search" },
        { path: "/llms.txt" },
        ...contentPages.map((page) => ({ path: markdownCopyPath(page.url) })),
      ],
    }),
    react(),
    failOnBuildWarning(),
  ],
});
