import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { contentPages } from "./content-pages";

test("each page of content/docs has its URL and the title of its frontmatter, with no quotes", () => {
  expect(contentPages).toContainEqual({ url: "/reference/keys", title: "Keys" });
  expect(contentPages.map(({ url }) => url)).toContain("/");
  for (const { url, title } of contentPages) {
    const file = join(import.meta.dirname, "content/docs", url === "/" ? "index" : url);
    expect(existsSync(`${file}.mdx`), url).toBe(true);
    expect(title, url).toMatch(/^[^"'].*[^"'\n]$/);
  }
});
