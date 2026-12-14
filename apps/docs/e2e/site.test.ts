// Builds the site, serves the staged files with Wrangler as the host does, and checks what a visitor gets over HTTP.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { basePath, siteRoot } from "../base-path";
import { contentPages as pages } from "../content-pages";
import { markdownCopyPath } from "../src/lib/markdown-links";

const appDir = join(import.meta.dirname, "..");
let origin = "";
let wrangler: ChildProcess | undefined;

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

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string")
    throw new Error("the port check got no TCP port");
  const { port } = address;
  server.close();
  await once(server, "close");
  return port;
}

beforeAll(async () => {
  const build = spawnSync("bun", ["run", "build"], { cwd: appDir, stdio: "inherit" });
  if (build.status !== 0) throw new Error(`the site build failed with exit code ${build.status}`);
  const port = await freePort();
  // wrangler's default inspector port is fixed (9229), so a second `wrangler dev` on the machine fails to bind it
  const inspectorPort = await freePort();
  origin = `http://127.0.0.1:${port}`;
  let output = "";
  let exitReason: string | undefined;
  wrangler = spawn(
    "bunx",
    [
      "wrangler",
      "dev",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--inspector-port",
      String(inspectorPort),
    ],
    { cwd: appDir, stdio: ["ignore", "pipe", "pipe"] },
  );
  const tap = (chunk: Buffer) => {
    output += chunk;
    process.stderr.write(chunk);
  };
  wrangler.stdout?.on("data", tap);
  wrangler.stderr?.on("data", tap);
  wrangler.on("error", (error) => (exitReason = error.message));
  wrangler.on(
    "exit",
    (code, signal) => (exitReason = signal ? `signal ${signal}` : `code ${code}`),
  );
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (exitReason)
      throw new Error(
        `wrangler dev exited with ${exitReason} before it answered on ${origin}:\n${output}`,
      );
    const answered = await fetch(origin).then(
      () => true,
      () => false,
    );
    if (answered) return;
    await sleep(250);
  }
  throw new Error(`wrangler dev did not answer on ${origin} within 30 s:\n${output}`);
}, 240_000);

afterAll(async () => {
  if (!wrangler || wrangler.exitCode !== null || wrangler.signalCode !== null) return;
  const exited = once(wrangler, "exit");
  wrangler.kill();
  await exited;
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

  // Installation runs muxa only as `muxa --version` and through a package runner, and the explainer would only say "Prints the version"
  test.each([
    "/reference/cli",
    ...pageUrls.filter((url) => url.startsWith("/guides/") && url !== "/guides/installation"),
  ])(
    "%s holds the command explainer, with the text of each word before the page hydrates",
    async (url) => {
      const html = await (await get(`${basePath}${url}`)).text();
      expect(html).toContain('aria-label="A muxa command to explain"');
      expect(html).toContain("Runs a script of a package.");
    },
  );

  // The product page at `/muxa` belongs to the den.ai site, so the docs answer nothing outside `/muxa/docs`.
  test.each([siteRoot, `${siteRoot}/`, "/no-such-path", `${basePath}/no-such-page`])(
    "%s answers 404",
    async (path) => {
      expect((await get(path)).status).toBe(404);
    },
  );
});
