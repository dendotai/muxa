import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import { defineConfig } from "vite";
import { basePath } from "./base-path";
import { contentPages } from "./content-pages";
import { markdownCopyPath } from "./src/lib/markdown-links";

export default defineConfig({
  base: `${basePath}/`,
  resolve: { tsconfigPaths: true },
  plugins: [
    fumadocsMdx(),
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
  ],
});
