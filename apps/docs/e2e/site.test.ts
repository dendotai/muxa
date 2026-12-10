// Builds the site, serves the staged files with Wrangler as the host does, and checks what a visitor gets over HTTP.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { basePath as productPagePath } from "../../web/base-path";
import { basePath } from "../base-path";

const appDir = join(import.meta.dirname, "..");
const docsDir = join(appDir, "content/docs");
let origin = "";
let wrangler: ChildProcess | undefined;

const pages = readdirSync(docsDir, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".mdx"))
  .map((file) => ({
    url: `/${file.replace(/\.mdx$/, "")}`.replace(/\/index$/, "") || "/",
    title: frontmatterTitle(readFileSync(join(docsDir, file), "utf8")),
  }));
const pageUrls = pages.map((page) => page.url);

function frontmatterTitle(source: string): string {
  const frontmatter = source.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  const title = frontmatter.match(/^title:\s*(.+?)\s*$/m)?.[1] ?? "";
  return title.replace(/^(["'])(.*)\1$/, "$2");
}

// React writes these five characters as entities in the page's <title>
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
  test(`${productPagePath} answers 200 with the product page, its hero, the editor window and a link to the docs`, async () => {
    const response = await get(productPagePath);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("<title>muxa</title>");
    expect(html).toContain(`href="${basePath}"`);
    expect(html).toContain("Show me</button>");
    // The editor window is in the page, under the hero
    expect(html).toContain('aria-label="The sample project shop"');
    const assets = [...html.matchAll(/(?:href|src)="(\/[^"]+\.(?:css|js))"/g)].map(
      ([, url]) => url ?? "",
    );
    expect(assets).not.toEqual([]);
    for (const url of assets) expect((await get(url)).status, url).toBe(200);
  });

  test(`${productPagePath}/ ends at the product page`, async () => {
    const response = await fetch(`${origin}${productPagePath}/`);
    expect(response.status).toBe(200);
    expect(new URL(response.url).pathname).toBe(productPagePath);
  });

  test.each(pages)(`${basePath}$url answers 200 with its page`, async ({ url, title }) => {
    expect(title).not.toBe("");
    const response = await get(url === "/" ? basePath : `${basePath}${url}`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain(`<title>${escapeHtml(title)} | muxa</title>`);
  });

  test("the search index holds every page", async () => {
    const response = await get(`${basePath}/api/search`);
    expect(response.status).toBe(200);
    const index = (await response.json()) as {
      internalDocumentIDStore: { internalIdToId: string[] };
    };
    expect(index.internalDocumentIDStore.internalIdToId).toEqual(expect.arrayContaining(pageUrls));
  });

  test.each(["/no-such-path", `${basePath}/no-such-page`])("%s answers 404", async (path) => {
    expect((await get(path)).status).toBe(404);
  });
});
