import { basePath } from "../base-path";

/** The headers of each answer on `https`. */
export const SECURITY_HEADERS = {
  "Content-Security-Policy": "frame-ancestors 'none'",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  // For this host alone: with `includeSubDomains`, a subdomain that answers only on `http` would stop working.
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
};

/**
 * How long a browser keeps an answer under `assets/`, or `undefined` for the host's own rule.
 *
 * A file there has its hash in its name, so a changed file has a new address. A missing one is never kept, because a deploy can bring it back.
 */
function assetCacheControl({ pathname }: URL, { ok, status }: Response): string | undefined {
  if (!pathname.startsWith(`${basePath}/assets/`)) return undefined;
  if (status === 404) return "no-store";
  // A 304 renews the copy the browser holds, with the headers it carries.
  return ok || status === 304 ? "public, max-age=31536000, immutable" : undefined;
}

type Env = { ASSETS: { fetch(request: Request): Promise<Response> } };

// `wrangler dev` has no certificate.
const isThisComputer = ({ hostname }: URL) => hostname === "localhost" || hostname === "127.0.0.1";

/** Sends plain `http` to the same address on `https`, and serves every other request from the built files with the security headers, and a file in `assets/` with a year of cache. */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const local = isThisComputer(url);
    if (url.protocol === "http:" && !local) {
      url.protocol = "https:";
      // A port that answers `http` answers no `https`.
      url.port = "";
      return new Response(null, { status: 308, headers: { Location: url.href } });
    }
    const file = await env.ASSETS.fetch(request);
    // The headers of an answer that came from `fetch` cannot be changed, so this is a copy.
    const response = new Response(file.body, file);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
    const cacheControl = assetCacheControl(url, file);
    if (cacheControl) response.headers.set("Cache-Control", cacheControl);
    // A browser would hold every dev server on this host name to `https` for a year.
    if (local) response.headers.delete("Strict-Transport-Security");
    return response;
  },
};
