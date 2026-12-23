import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import worker, { SECURITY_HEADERS } from "./worker";

const envWith = (answer: Response) => ({
  ASSETS: { fetch: vi.fn(async (_request: Request) => answer) },
});

test("a request on http goes to the same address on https, before a file is read", async () => {
  const env = envWith(new Response("page"));

  const response = await worker.fetch(
    new Request("http://example.com:8080/muxa/docs/tutorial?tab=npm"),
    env,
  );

  expect(response.status).toBe(308);
  expect(response.headers.get("location")).toBe("https://example.com/muxa/docs/tutorial?tab=npm");
  expect(env.ASSETS.fetch).not.toHaveBeenCalled();
});

test("wrangler dev answers on http, with no Strict-Transport-Security", async () => {
  const response = await worker.fetch(
    new Request("http://localhost:8787/muxa/docs"),
    envWith(new Response("page")),
  );

  expect(response.status).toBe(200);
  expect(response.headers.has("Strict-Transport-Security")).toBe(false);
});

test("an answer whose headers cannot change gets the security headers and keeps its own", async () => {
  const response = await worker.fetch(
    new Request("https://example.com/muxa/docs/"),
    envWith(Response.redirect("https://example.com/muxa/docs", 307)),
  );

  expect(response.status).toBe(307);
  expect(response.headers.get("location")).toBe("https://example.com/muxa/docs");
  for (const [name, value] of Object.entries(SECURITY_HEADERS))
    expect(response.headers.get(name)).toBe(value);
});

test("the files that skip the Worker get the same headers", () => {
  const file = readFileSync(join(import.meta.dirname, "../public/_headers"), "utf8");
  const lines = Object.entries(SECURITY_HEADERS).map(([name, value]) => `  ${name}: ${value}\n`);
  expect(file).toBe(`/*\n${lines.join("")}`);
});
