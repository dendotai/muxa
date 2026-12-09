import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { basePath } from "./base-path";

export default defineConfig({
  base: `${basePath}/`,
  resolve: { tsconfigPaths: true },
  plugins: [
    tanstackStart({
      // No link crawling: the page's links leave this app (the docs, GitHub).
      prerender: { enabled: true, crawlLinks: false },
      pages: [{ path: "/" }],
    }),
    react(),
  ],
});
