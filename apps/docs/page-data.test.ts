import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { contentPages } from "./content-pages";
import { pageData } from "./page-data";

const { resolveId, load, hotUpdate } = pageData() as unknown as {
  resolveId(id: string): string | undefined;
  load(id: string): Promise<string | undefined>;
  hotUpdate(this: object, change: { file: string }): void;
};
const ID = resolveId("virtual:page-data") as string;

test("the module has the title of each page and the sidebar, and is the only one the plugin gives", async () => {
  const code = (await load(ID)) as string;
  const { pages, pageTree } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
  expect(
    Object.entries<{ title: string }>(pages)
      .map(([url, { title }]) => ({ url, title }))
      .sort((a, b) => a.url.localeCompare(b.url)),
  ).toEqual([...contentPages].sort((a, b) => a.url.localeCompare(b.url)));
  expect(JSON.stringify(pageTree)).toContain('"url":"/reference/keys"');

  expect(resolveId("react")).toBeUndefined();
  expect(await load("react")).toBeUndefined();
});

test("a changed page is read again at the next page load of the dev server, once the module was loaded", () => {
  const change = (file: string, loaded: Map<string, object>) => {
    const invalidateModule = vi.fn();
    const moduleGraph = { getModuleById: (id: string) => loaded.get(id), invalidateModule };
    hotUpdate.call({ environment: { moduleGraph } }, { file: join(import.meta.dirname, file) });
    return invalidateModule.mock.calls;
  };
  const module = {};
  const loaded = new Map([[ID, module]]);
  expect(change("content/docs/tutorial.mdx", loaded)).toEqual([[module]]);
  expect(change("content/docs/tutorial.mdx", new Map())).toEqual([]);
  expect(change("src/router.tsx", loaded)).toEqual([]);
});
