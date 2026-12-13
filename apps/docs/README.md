# muxa Documentation

The documentation site for muxa, built with [Fumadocs](https://fumadocs.dev/) on [TanStack Start](https://tanstack.com/start). Every page and the search index are prerendered to static files, which Cloudflare Workers static assets serve. Bun installs and runs it, as in the rest of the repo.

## URLs

- **Production**: <https://den.ai/muxa/docs>.
- **Local**: <http://localhost:8787/muxa/docs> after `bun run preview`, which serves the built files as the host does. `bun run dev` starts the Vite dev server.

## Commands

```bash
bun run dev      # build packages/muxa, then start the Vite dev server
bun run build    # build packages/muxa, then prerender the site to dist/client
bun run preview  # build, then serve dist/client with wrangler dev
bun run e2e      # build, serve with wrangler dev, and check the site over HTTP
```

## Base Path

The docs are served under `/muxa/docs`, set once in `base-path.ts`. The product page at `/muxa` is part of the den.ai site, not of this repo ([issue #102](https://github.com/dendotai/muxa/issues/102)).

- `vite.config.ts` sets Vite's `base` from it, so every asset link carries the prefix.
- The router and the search dialog read it as `import.meta.env.BASE_URL`.
- Links inside the content are written from the docs root without the prefix (`/usage`); the router adds it.
- Decision: a moved or deleted page gets no redirect, because no reader relies on an old docs address.
- The prerender writes files without the prefix, so `assets.base_path` in `wrangler.jsonc` serves `dist/client` under `/muxa/docs`.

## Prerendering

`vite.config.ts` turns on TanStack Start's prerender with link crawling, from `/` and `/api/search`.

- Each page is a full HTML file with its content and plain links, so it reads and navigates with JavaScript off. With JavaScript on, the page hydrates, and a click loads only the next page's content chunk. TanStack Start's SPA mode, which ships one empty shell, is not used.
- The docs page loader in `src/routes/$.tsx` runs in the browser too, with no server function, because TanStack Start's static server functions fetch their data from `/__tsr/` at the host root, outside the base path ([TanStack/router#6152](https://github.com/TanStack/router/issues/6152)).
- `src/routes/__root.tsx` imports the stylesheet as a side effect, because the `app.css?url` link in the prerendered HTML names a file the client build never writes.
- A link in the content to a page that does not exist fails the build.

## Font

The docs use Inter from `@fontsource-variable/inter`, imported in `src/styles/app.css` and set as `--font-sans`, as Stack's web app does with Geist. Fumadocs UI sets no font of its own. The font files are served from the site itself, and the browser fetches only the character sets a page uses.

## Images

- Decision: images in the content are hosted on Cloudflare R2, never on a third-party host such as shields.io.
  - The build reads the size of each remote image from its host, so the page reserves its space; a host that is slow or down fails the build ([issue #98](https://github.com/dendotai/muxa/issues/98)).
- Rejected: badges on the docs pages; `external: false` in the image plugin's options, because a page without image sizes moves when the image loads.

## Search

Search uses Orama over a static index.

- `src/routes/api/search.ts` answers with `staticGET()`, and the prerender writes it to `/muxa/docs/api/search`.
- The search dialog downloads that index and searches it in the browser (`type: "static"` in `src/routes/__root.tsx`).

## The HTTP Test

`e2e/site.test.ts` builds the site, serves `dist/client` with `wrangler dev`, and checks:

- `/muxa` and `/muxa/` answer 404, because the product page there belongs to the den.ai site.
- Each page in `content/docs` answers 200 under `/muxa/docs`.
- The search index answers and holds every page.
- The sidebar shows Tutorial, How-to guides, Reference and Explanation, in that order.
- The Limitations page holds each heading of the repo's `docs/limitations.md`, which it includes at build time.
- The CLI reference names every option of the options table that `@den-ai/muxa/parser` exports.
- An unknown path answers 404.

The `e2e` workflow (`.github/workflows/e2e.yml`) runs it on each pull request that changes a path its `paths` list names.

## Hosting

- Decision: Fumadocs on TanStack Start, with every page prerendered to static files; Next.js is not used.
- Decision: the site is at `den.ai/muxa` and the docs at `den.ai/muxa/docs`; `muxa-prod` claims those routes in `wrangler.jsonc`.
  - These routes win over the den.ai main site's Worker, which holds the Custom Domain `den.ai` and the route `den.ai/*`: Cloudflare runs a route before a Custom Domain on the same hostname, and the more specific route first.
  - The workers.dev URL and preview URLs are off, so no second public copy exists.
- Decision: the site deploys only from `main`, and pull requests get no preview deploy.
  - The `deploy-docs` workflow (`.github/workflows/deploy-docs.yml`) builds the site on each pull request and deploys on a push to `main` or a manual run on `main`.
  - Its Cloudflare API token needs permission to claim routes on the `den.ai` zone.
- Rejected: Next.js, `docs.den.ai`, PR previews.

## Adding Documentation

- Create a new `.mdx` file in `content/docs/`.
- Add frontmatter with `title` and `description`.
- Add the page name to `pages` in the `meta.json` of its directory: `content/docs/meta.json` lists the sections and their pages, and `content/docs/reference/meta.json` the Reference pages.
