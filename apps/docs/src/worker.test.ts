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

test.each([
  { status: 200, cacheControl: "public, max-age=31536000, immutable" },
  { status: 304, cacheControl: "public, max-age=31536000, immutable" },
  { status: 404, cacheControl: "no-store" },
  { status: 500, cacheControl: "public, max-age=0, must-revalidate" },
])(
  'a $status under assets/ has the Cache-Control "$cacheControl" and the security headers',
  async ({ status, cacheControl }) => {
    const response = await worker.fetch(
      new Request("https://example.com/muxa/docs/assets/index-Kw1wC4Uz.js"),
      envWith(
        new Response(null, {
          status,
          headers: { "Cache-Control": "public, max-age=0, must-revalidate" },
        }),
      ),
    );

    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe(cacheControl);
    expect(Object.fromEntries(response.headers)).toMatchObject(
      Object.fromEntries(
        Object.entries(SECURITY_HEADERS).map(([name, value]) => [name.toLowerCase(), value]),
      ),
    );
  },
);

test("a page keeps the host's Cache-Control, so a reader gets a new version at once", async () => {
  const response = await worker.fetch(
    new Request("https://example.com/muxa/docs/tutorial"),
    envWith(
      new Response("page", { headers: { "Cache-Control": "public, max-age=0, must-revalidate" } }),
    ),
  );

  expect(response.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
});
