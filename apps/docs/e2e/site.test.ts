// Builds the site, serves the staged files with Wrangler as the host does, and checks what a visitor gets over HTTP.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { basePath, siteRoot } from "../base-path";

const appDir = join(import.meta.dirname, "..");
const port = 8790 + Math.floor(Math.random() * 100);
const origin = `http://127.0.0.1:${port}`;
let wrangler: ChildProcess | undefined;

const pageUrls = readdirSync(join(appDir, "content/docs"), { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".mdx"))
  .map((file) => file.replace(/\.mdx$/, ""))
  .map((slug) => `/${slug}`.replace(/\/?index$/, "") || "/");

beforeAll(async () => {
  const build = spawnSync("bun", ["run", "build"], { cwd: appDir, stdio: "inherit" });
  if (build.status !== 0) throw new Error(`the site build failed with exit code ${build.status}`);
  wrangler = spawn("bunx", ["wrangler", "dev", "--ip", "127.0.0.1", "--port", String(port)], {
    cwd: appDir,
    stdio: ["ignore", "ignore", "inherit"],
  });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (
      await fetch(origin).then(
        () => true,
        () => false,
      )
    )
      return;
    await sleep(250);
  }
  throw new Error(`wrangler dev did not answer on ${origin} within 30 s`);
}, 240_000);

afterAll(() => wrangler?.kill());

const get = (path: string) => fetch(`${origin}${path}`, { redirect: "manual" });

describe("the built site", () => {
  test.each([siteRoot, `${siteRoot}/`])("%s redirects to the docs with a 302", async (path) => {
    const response = await get(path);
    expect(response.status).toBe(302);
    expect(new URL(response.headers.get("location") ?? "", origin).pathname).toBe(basePath);
  });

  test.each(pageUrls)(`${basePath}%s answers 200 with its page`, async (url) => {
    const response = await get(url === "/" ? basePath : `${basePath}${url}`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain(`href="${basePath}/assets/`);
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
