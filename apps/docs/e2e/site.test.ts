// Checks what a visitor gets over HTTP from the built site, served as the host serves it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { basePath, siteRoot } from "../base-path";
import { contentPages as pages } from "../content-pages";
import { markdownCopyPath } from "../src/lib/markdown-links";
import { buildAndServe } from "./serve";

const appDir = join(import.meta.dirname, "..");
let origin = "";
let stop: (() => Promise<void>) | undefined;

const pageUrls = pages.map((page) => page.url);
const sections = ["Tutorial", "How-to guides", "Reference", "Explanation"];
const limitations = readFileSync(join(appDir, "../../docs/limitations.md"), "utf8");

// React writes these five characters as entities in the page's text, its <title> included
function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
}

beforeAll(async () => {
  ({ origin, stop } = await buildAndServe());
}, 240_000);

afterAll(async () => {
  await stop?.();
});

const get = (path: string) => fetch(`${origin}${path}`, { redirect: "manual" });

describe("the built site", () => {
  test.each(pages)(
    `${basePath}$url answers 200 with its page and its Copy Markdown button`,
    async ({ url, title }) => {
      expect(title).not.toBe("");
      const response = await get(url === "/" ? basePath : `${basePath}${url}`);
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toContain(`<title>${escapeHtml(title)} | muxa</title>`);
      expect(html).toContain("Copy Markdown</button>");
    },
  );

  test("the search index holds every page", async () => {
    const response = await get(`${basePath}/api/search`);
    expect(response.status).toBe(200);
    const index = (await response.json()) as {
      internalDocumentIDStore: { internalIdToId: string[] };
    };
    expect(index.internalDocumentIDStore.internalIdToId).toEqual(expect.arrayContaining(pageUrls));
  });

  test("llms.txt lists every page, with its title and the URL of its Markdown copy", async () => {
    const response = await get(`${basePath}/llms.txt`);
    expect(response.status).toBe(200);
    const llmsTxt = await response.text();
    for (const { url, title } of pages)
      expect(llmsTxt).toContain(`[${title}](${basePath}${markdownCopyPath(url)})`);
  });

  test.each(pages)(
    `the Markdown copy of $url holds the page's text, with no MDX markup`,
    async ({ url }) => {
      const response = await get(`${basePath}${markdownCopyPath(url)}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toMatch(/^text\/markdown/);
      const markdown = await response.text();
      expect(markdown).toMatch(/^# \S/);
      // A code block shows code as written, an `import` or a `<tag>` included
      const prose = markdown.replace(/^```[\s\S]*?^```$/gm, "");
      // A component's tag, a JSX attribute, an ESM import, and a Fumadocs heading id
      expect(prose).not.toMatch(/<\/?[A-Z]\w*[\s/>]/);
      expect(prose).not.toContain("className=");
      expect(prose).not.toMatch(/^import /m);
      expect(prose).not.toMatch(/^#+ .* \[#[\w-]+\]$/m);
    },
  );

  test("a link in a Markdown copy goes to the Markdown copy of the page it names", async () => {
    const markdown = await (await get(`${basePath}/guides/start-order.md`)).text();
    expect(markdown).toContain(`(${basePath}/reference/cli.md#dep)`);
  });

  test("readme-header.svg is served as an SVG image, and the Introduction page shows it", async () => {
    const response = await get(`${basePath}/readme-header.svg`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^image\/svg\+xml/);
    expect(await response.text()).toMatch(/^<svg [^>]*role="img"/);
    expect(await (await get(basePath)).text()).toContain(`src="${basePath}/readme-header.svg"`);
  });

  test("the sidebar shows the four sections, in order", async () => {
    const html = await (await get(basePath)).text();
    const sidebar = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
    const at = sections.map((section) => sidebar.indexOf(`>${section}<`));
    expect(at.every((index) => index >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  test("the Keys page holds the first frame of the simulated screen, so it shows before the page hydrates", async () => {
    const html = await (await get(`${basePath}/reference/keys`)).text();
    expect(html).toContain('aria-label="The muxa screen, simulated"');
    for (const tabName of ["api:dev", "web:dev", "db"]) expect(html).toContain(` ${tabName}`);
  });

  test("the Limitations page holds each heading of docs/limitations.md", async () => {
    const headings = [...limitations.matchAll(/^## (.+)$/gm)].map((match) => match[1] ?? "");
    expect(headings.length).toBeGreaterThan(0);
    const html = await (await get(`${basePath}/reference/limitations`)).text();
    for (const heading of headings) expect(html).toContain(escapeHtml(heading));
  });

  test("the CLI reference names every option of the options table, with its details at the anchor its row links to", async () => {
    const html = await (await get(`${basePath}/reference/cli`)).text();
    // The site build writes the package's `dist/`, so the table is read after it
    const { OPTIONS } = await import("@den-ai/muxa/parser");
    for (const option of OPTIONS) {
      expect(html).toContain(`>${option.long}</code>`);
      if (option.short) expect(html).toContain(`>${option.short}</code>`);
      expect(html).toContain(`id="${option.long.slice(2)}"`);
    }
  });

  test("the Markdown copy of the CLI reference holds the options as a table", async () => {
    const markdown = await (await get(`${basePath}/reference/cli.md`)).text();
    const { OPTIONS } = await import("@den-ai/muxa/parser");
    const rows = markdown.split("\n").filter((line) => line.startsWith("|"));
    for (const { long } of OPTIONS) {
      expect(rows.some((row) => row.includes(`\`${long}\`](#${long.slice(2)}`))).toBe(true);
    }
  });

  // Installation runs muxa only as `muxa --version` and through a package runner, and the explainer would only say "Prints the version"
  test.each([
    "/reference/cli",
    ...pageUrls.filter((url) => url.startsWith("/guides/") && url !== "/guides/installation"),
  ])(
    "%s holds the command explainer, with the text of each word before the page hydrates",
    async (url) => {
      const html = await (await get(`${basePath}${url}`)).text();
      expect(html).toContain('aria-label="A muxa command to explain"');
      expect(html).toContain(escapeHtml("Runs a package's script."));
    },
  );

  /** The address of a file in `assets/` that the Introduction page loads. */
  async function assetOfFirstPage(extension: "js" | "css"): Promise<string> {
    const html = await (await get(basePath)).text();
    const path = new RegExp(`"([^"]+/assets/[^"]+\\.${extension})"`).exec(html)?.[1];
    if (path === undefined)
      throw new Error(`the Introduction page loads no .${extension} file from assets/`);
    return path;
  }

  const missingAsset = `${basePath}/assets/no-such-file.js`;

  test.each(["js", "css"] as const)(
    "a browser keeps a .%s file in assets/ for a year",
    async (extension) => {
      const response = await get(await assetOfFirstPage(extension));
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    },
  );

  test("a browser keeps neither a page nor the 404 of a missing file in assets/", async () => {
    const missing = await get(missingAsset);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("cache-control")).toBe("no-store");
    expect((await get(basePath)).headers.get("cache-control")).toBe(
      "public, max-age=0, must-revalidate",
    );
  });

  test("a page, an unknown path, readme-header.svg and a file in assets/, found or missing, carry the security headers", async () => {
    const script = await assetOfFirstPage("js");
    for (const path of [
      basePath,
      `${basePath}/no-such-page`,
      `${basePath}/readme-header.svg`,
      script,
      missingAsset,
    ]) {
      const { headers } = await get(path);
      expect(Object.fromEntries(headers), path).toMatchObject({
        "content-security-policy": "frame-ancestors 'none'",
        "referrer-policy": "strict-origin-when-cross-origin",
        "x-content-type-options": "nosniff",
      });
    }
  });

  // The product page at `/muxa` belongs to the den.ai site, so the docs answer nothing outside `/muxa/docs`.
  test.each([siteRoot, `${siteRoot}/`, "/no-such-path", `${basePath}/no-such-page`])(
    "%s answers 404",
    async (path) => {
      expect((await get(path)).status).toBe(404);
    },
  );
});
