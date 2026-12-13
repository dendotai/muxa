import { describe, expect, test } from "vitest";
import { basePath } from "../../base-path";
import { linkMarkdownCopies } from "./markdown-links";

describe("linkMarkdownCopies", () => {
  test("a link to a page goes to its Markdown copy, under the base path, with its anchor", () => {
    expect(
      linkMarkdownCopies("See [`--dep`](/reference/cli#dep) and [Keys](/reference/keys)."),
    ).toBe(
      `See [\`--dep\`](${basePath}/reference/cli.md#dep) and [Keys](${basePath}/reference/keys.md).`,
    );
  });

  test("a link to the first page goes to /index.md", () => {
    expect(linkMarkdownCopies("[Home](/)")).toBe(`[Home](${basePath}/index.md)`);
  });

  test("an anchor on the same page and an outside link stay", () => {
    const text = "[Copy mode](#copy-mode) and [Biome](https://biomejs.dev/)";
    expect(linkMarkdownCopies(text)).toBe(text);
  });

  test("a code block stays as written", () => {
    const text = "```md\n[a](/reference/cli)\n```";
    expect(linkMarkdownCopies(text)).toBe(text);
  });
});
