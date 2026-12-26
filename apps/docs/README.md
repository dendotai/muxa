# muxa Documentation

The documentation site for muxa, built with [Fumadocs](https://fumadocs.dev/) on [TanStack Start](https://tanstack.com/start). Every page and the search index are prerendered to static files, which a Cloudflare Worker serves from its static assets. Bun installs and runs it, as in the rest of the repo.

## URLs

- **Production**: <https://den.ai/muxa/docs>.
- **Local**: <http://localhost:8787/muxa/docs> after `bun run preview`, which serves the built files as the host does. `bun run dev` starts the Vite dev server.

## Commands

```bash
bun run dev      # build packages/muxa, then start the Vite dev server
bun run build    # build packages/muxa, then prerender the site to dist/client
bun run preview  # build, then serve dist/client with wrangler dev
bun run e2e      # build, serve with wrangler dev, and check the site over HTTP and in Chromium
```

The unit tests of the app sit beside its files in `src/`; a `*.browser.test.tsx` runs in Chromium. `bun run chromium` downloads the Chromium of both kinds of browser tests. [docs/agents/testing.md](../../docs/agents/testing.md) says how the repo's tests run.

## Base Path

The docs are served under `/muxa/docs`, set once in `base-path.ts`.

- `vite.config.ts` sets Vite's `base` from it, so every asset link carries the prefix.
- The router and the search dialog read it as `import.meta.env.BASE_URL`.
- Links inside the content are written from the docs root without the prefix (`/tutorial`); the router adds it.
- Decision: a moved or deleted page gets no redirect, because no reader relies on an old docs address.
- The prerender writes files without the prefix, so `assets.base_path` in `wrangler.jsonc` serves `dist/client` under `/muxa/docs`.

## Prerendering

`vite.config.ts` turns on TanStack Start's prerender with link crawling, from `/`, `/api/search` and the [files for agents](#files-for-agents), which no page links to.

- Each page is a full HTML file with its content and plain links, so it reads and navigates with JavaScript off. With JavaScript on, the page hydrates, and a click loads only the next page's content chunk. TanStack Start's SPA mode, which ships one empty shell, is not used.
- The docs page loader in `src/routes/$.tsx` runs in the browser too, with no server function, because TanStack Start's static server functions fetch their data from `/__tsr/` at the host root, outside the base path ([TanStack/router#6152](https://github.com/TanStack/router/issues/6152)).
- Fumadocs MDX reads frontmatter and meta files on the server only, so the build gives the browser the sidebar tree and each page's title and description as the module `virtual:page-data` (`page-data.ts`). The browser loads each page's content through `docs.client()`.
- `src/routes/__root.tsx` imports the stylesheet as a side effect, because the `app.css?url` link in the prerendered HTML names a file the client build never writes.
- A link in the content to a page that does not exist fails the build.

## Font

The docs use Inter from `@fontsource-variable/inter`, imported in `src/styles/app.css` and set as `--font-sans`, as Stack's web app does with Geist. Fumadocs UI sets no font of its own. The font files are served from the site itself, and the browser fetches only the character sets a page uses. Each page preloads the Latin file, and until it arrives the text shows in Arial with Inter's size, from a `@font-face` in `src/styles/app.css` for each weight the docs use; a new weight gets its own, because text otherwise moves when Inter arrives.

## Images

- Decision: images in the content are hosted on Cloudflare R2, never on a third-party host such as shields.io.
  - The build reads the size of each remote image from its host, so the page reserves its space; a host that is slow or down fails the build ([issue #98](https://github.com/dendotai/muxa/issues/98)).
- Rejected: badges on the docs pages; `external: false` in the image plugin's options, because a page without image sizes moves when the image loads.

## Search

Search uses Orama over a static index.

- `src/routes/api/search.ts` answers with `staticGET()`, and the prerender writes it to `/muxa/docs/api/search`.
- The search dialog downloads that index and searches it in the browser (`type: "static"` in `src/routes/__root.tsx`).

## Files for Agents

Agents read the docs as Markdown, through fumadocs' `llms()` in `src/lib/agent-files.ts`.

- `/muxa/docs/llms.txt` lists every page with its title, its description, and the URL of its Markdown copy.
- Each page's Markdown copy is at its URL plus `.md` (`/muxa/docs/reference/cli.md`), and the first page's at `/muxa/docs/index.md`. A link in it goes to the Markdown copy of the page it names.
- Each page has a Copy Markdown button above its title, which copies that Markdown copy.
- fumadocs-mdx writes each page's Markdown from the same MDX (`includeProcessedMarkdown` in `src/lib/source.ts`). An MDX component shows in it in its Markdown form from `src/lib/markdown-components.tsx`, so a new component gets its Markdown form there too, or the copy shows its JSX tag and the HTTP test fails.
- `src/routes/$.tsx` answers these paths before the page route, and `content-pages.ts` lists them for the prerender.
- `src/lib/markdown-links.ts` turns a link in a Markdown copy into the link to the other page's Markdown copy.

## The HTTP Test

`e2e/site.test.ts` builds the site, serves `dist/client` with `wrangler dev`, and checks:

- `/muxa` and `/muxa/` answer 404, because the product page there belongs to the den.ai site.
- Each page in `content/docs` answers 200 under `/muxa/docs`.
- The search index answers and holds every page.
- `llms.txt` lists every page, each page's Markdown copy answers with no MDX markup, and each page has its Copy Markdown button.
- A link in a Markdown copy goes to the Markdown copy of the page it names.
- `readme-header.svg` is served as an SVG image, and the Introduction page shows it.
- The sidebar shows Tutorial, How-to guides, Reference and Explanation, in that order.
- The Keys page holds the first frame of the simulated screen.
- The Limitations page holds each heading of the repo's `docs/limitations.md`, which it includes at build time.
- The CLI reference names every option of the options table that `@den-ai/muxa/parser` exports, with its details at the anchor its row links to.
- An unknown path answers 404.
- A browser keeps a file in `assets/` for a year, and keeps neither a page nor the 404 of a missing file there.
- A page, an unknown path, `readme-header.svg` and a file in `assets/`, found or missing, carry the security headers.

The `e2e` workflow (`.github/workflows/e2e.yml`) runs it on each pull request that changes a path its `paths` list names.

## The Browser Tests

`e2e/browser/*.spec.ts` run in Chromium through Playwright (`playwright.config.ts`): `bun run e2e:browser` downloads Chromium, builds the site, and serves it with `wrangler dev` (`e2e/serve.ts`, which the HTTP test shares). They check that the package-manager switch picks every command, in a code block and in a sentence, on the page, after a reload, on the next page, and from the drawer on a phone, and that a reload shows the stored pick before the page's code runs. On an emulated touch screen they check that the text of the command explainer's field is at least 16px, because Safari on a phone zooms in on a smaller one, and lies on the coloured words. The `docs site in Chromium` job of the `e2e` workflow runs them.

## The Package-Manager Switch

One switch picks the package manager of every command on the docs, in a code block, a table and a sentence, and stores the pick.

- A page holds the npm form alone (`npm run dev`, `npx vite`, `npm install -D …`). `src/lib/remark-package-manager-commands.ts`, which `source.config.ts` adds to the Markdown build, writes it once per package manager, and `src/lib/package-manager-commands.ts` holds what each one calls a command. A text that tells of npm itself keeps its form with a placeholder: `npm run <script>`.
- Text that differs by more than the command takes a `<PackageManagerTabs>` with one `<Tab>` per manager in the page, as in Install muxa.
- The Markdown copies have no switch, so they show the npm form.

- On a wide screen the switch sits in the page's top bar, left of the GitHub icon (`Actions` in `src/components/LayoutSlots.tsx`). On a phone it is a dropdown in the sidebar drawer, beside the light/dark toggle, in the slot Fumadocs draws only there (`ThemeSwitch` in the same file).
- `src/components/PackageManagerTabs.tsx` draws a command block as a Fumadocs tab set with no tab row, and keeps every manager's command in the built page.
- The built page holds Bun picked, and Fumadocs reads the stored pick only once React runs. A script in `<head>` (`src/lib/package-manager.ts`) puts the stored pick on `<html>` before the page paints, and `src/styles/app.css` shows that manager's tab and commands, so a reload never shows Bun first.

## The Link Check

The `links` job of the same workflow builds the site and runs lychee on every page of `dist/client` and on the root `README.md`. It fails on a link to a page or an anchor the build lacks, and on an outside link that does not answer. A README link to `https://den.ai/muxa/docs` is checked against the built pages, so a PR that moves a page fails before the deploy. The job's comments say how each lychee option maps a link to a built file.

## The Simulated Screen

The Keys reference shows a simulated muxa screen, so a reader tries each key on the page that lists it. It is a copy of the one on the product page at `den.ai/muxa`, which the den.ai site builds: its rules, its component and its styles. The docs keep their own copy, which runs one fixed command with three processes.

- `src/simulated-screen/` holds the rules as plain TypeScript, with no React and no DOM: the colours and cells of the grid (`styled-text.ts`), the processes and what each prints (`sample-project.ts`), what each key and click does and the frame the screen shows (`screen.ts`), and a store of one screen's state (`store.ts`).
- `src/components/SimulatedScreen.tsx` draws a frame, sends keys, clicks, drags and the wheel, and writes the copied text to the clipboard. `src/styles/simulated-screen.css` holds its styles.
- The docs draw the screen inside a terminal window of their own, with a title bar, which the den.ai page does not have.
- The Keys tables have a column In the simulator (`src/components/InSimulator.tsx`): a check mark for a key the simulator has, an empty cell for one it lacks.
- `src/real-muxa/screen.test.ts` starts the muxa that this repo builds in a pseudo-terminal and compares its screen with the simulated one, cell by cell; its first comment lists the parts it compares. A change to muxa's screen fails it until the copy follows.

## The Page Commands Test

`src/page-commands.test.ts` reads each `muxa` command of the Tutorial, the How-to guides and the Explanation pages, in a `bash` block, a `package.json` script of a `json` block, or a table cell, and checks that `parseArguments` of `@den-ai/muxa/parser` accepts it, so a changed flag fails `bun run test` until the pages follow. It reads the commands of the command explainers too. It checks the words of a command, not what the processes do.

## The Command Explainer

The CLI reference and the How-to guides show a muxa command that the reader edits, with the tabs it starts and what each word means (`src/components/CommandExplainer.tsx`).

- `src/command-explainer/explain.ts` reads the command through `parseArguments` of `@den-ai/muxa/parser`, in the browser, so it accepts and rejects what muxa does.
- `src/command-explainer/figure.ts` lays out the explained words, as the product page at `den.ai/muxa` does.

## The README Header

The root `README.md` and the Introduction page open with an animated SVG: a prompt types the README's example command, and the muxa screen starts each of its processes.

- `scripts/readme-header.ts` writes it to `public/readme-header.svg` on each `generate`, so the site serves it at `/muxa/docs/readme-header.svg`. The README links that absolute URL, because npm resolves no relative image.
- `src/readme-header/` holds its parts as plain TypeScript: the command and the processes it starts (`readme-command.ts`), the frames (`frames.ts`), and the SVG (`svg.ts`).
- `src/readme-header/readme.test.ts` checks that the README, which is also the npm page, holds only what npm renders: no Mermaid block, GitHub alert, relative link or badge; `bun run lint` fails on an emoji in any Markdown file.

## Hosting

- Decision: Fumadocs on TanStack Start, with every page prerendered to static files; Next.js is not used.
- Decision: the docs are at `den.ai/muxa/docs`; `muxa-prod` claims only `den.ai/muxa/docs` and `den.ai/muxa/docs/*` in `wrangler.jsonc`. The product page at `den.ai/muxa` belongs to the den.ai site, not to this repo ([issue #102](https://github.com/dendotai/muxa/issues/102)).
  - These routes win over the den.ai main site's Worker, which holds the Custom Domain `den.ai` and the route `den.ai/*`: Cloudflare runs a route before a Custom Domain on the same hostname, and the more specific route first.
  - The workers.dev URL and preview URLs are off, so no second public copy exists.
- Decision: the site deploys only from `main`, release or not, and pull requests get no preview deploy.
  - The `deploy-docs` workflow (`.github/workflows/deploy-docs.yml`) builds the site on each pull request into `dev` or `main` that changes a path its `paths` list names, and deploys on such a push to `main` or a manual run on `main`.
  - Its Cloudflare API token needs permission to claim routes on the `den.ai` zone.
- Rejected: Next.js, `docs.den.ai`, PR previews.

## HTTPS, Security Headers and Cache

`src/worker.ts` runs before each page and file: it sends plain `http` to the same address on `https`, and adds the security headers to every other answer.

- A browser keeps a file in `assets/` for a year without asking again, because its name holds its hash and a changed file has a new name. It asks for a page again on each visit, so a reader gets a new version at once.
- The 404 of a missing file in `assets/` is never kept. A `_headers` file cannot tell it from a found file, so these files go through the Worker too (`run_worker_first` in `wrangler.jsonc`). A request that starts a Worker is billed: the plan includes 10 million a month, and one more million costs $0.30.
- No other website can show a docs page in a frame. One that needs to is named in `frame-ancestors`, in `src/worker.ts`.
- `Strict-Transport-Security` holds for the whole host `den.ai`, not only for the docs, because a browser stores it per host.
- `bun run preview` answers on plain `http`, because `dev.host` in `wrangler.jsonc` gives the Worker the host `localhost`.

## Adding Documentation

- Create a new `.mdx` file in `content/docs/`.
- Add frontmatter with `title` and `description`.
- Add the page name to `pages` in the `meta.json` of its directory: `content/docs/meta.json` lists the sections and their pages, `content/docs/guides/meta.json` the How-to guides, and `content/docs/reference/meta.json` the Reference pages.
- Nothing checks the format of the `.mdx` pages, because Biome has no MDX handler yet ([biomejs/biome#13137](https://github.com/biomejs/biome/issues/13137)). A Biome release that handles `.mdx` closes the gap.
