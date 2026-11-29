import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import { defineConfig } from "vite";
import { basePath } from "./base-path";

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
      // No page links to the search index, so crawling alone misses it.
      pages: [{ path: "/api/search" }],
    }),
    react(),
  ],
});
