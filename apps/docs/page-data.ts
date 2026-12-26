import { join } from "node:path";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import { type Plugin, runnerImport } from "vite";

const moduleId = "virtual:page-data";
const resolvedId = `\0${moduleId}`;
const contentDir = join(import.meta.dirname, "content/docs");

export function pageData(): Plugin {
  return {
    name: "muxa-docs-page-data",
    resolveId: (id) => (id === moduleId ? resolvedId : undefined),
    // In `vite dev`, a changed title or meta file reaches the sidebar at the next page load
    hotUpdate({ file }) {
      if (!file.startsWith(contentDir)) return;
      const module = this.environment.moduleGraph.getModuleById(resolvedId);
      if (module) this.environment.moduleGraph.invalidateModule(module);
    },
    async load(id) {
      if (id !== resolvedId) return;
      const { source } = (
        await runnerImport<typeof import("./src/lib/source")>("./src/lib/source.ts", {
          root: import.meta.dirname,
          plugins: [fumadocsMdx()],
          resolve: { tsconfigPaths: true },
        })
      ).module;
      const pages = Object.fromEntries(
        source
          .getPages()
          .map((page) => [
            page.url,
            { path: page.path, title: page.data.title, description: page.data.description },
          ]),
      );
      return [
        `export const pageTree = ${JSON.stringify(source.getPageTree())};`,
        `export const pages = ${JSON.stringify(pages)};`,
      ].join("\n");
    },
  };
}
