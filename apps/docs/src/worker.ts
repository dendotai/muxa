/**
 * The headers of each answer on `https`. `public/_headers` repeats them for the files in `assets/`, which Cloudflare serves without this code, and `worker.test.ts` keeps the two equal.
 */
export const SECURITY_HEADERS = {
  "Content-Security-Policy": "frame-ancestors 'none'",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  // For this host alone: with `includeSubDomains`, a subdomain that answers only on `http` would stop working.
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
};

type Env = { ASSETS: { fetch(request: Request): Promise<Response> } };

// `wrangler dev` has no certificate.
const isThisComputer = ({ hostname }: URL) => hostname === "localhost" || hostname === "127.0.0.1";

/** Sends plain `http` to the same address on `https`, and serves every other request from the built files with the security headers. */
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
    // A browser would hold every dev server on this host name to `https` for a year.
    if (local) response.headers.delete("Strict-Transport-Security");
    return response;
  },
};
