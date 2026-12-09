# muxa Product Page

The product page for muxa, built with [TanStack Start](https://tanstack.com/start) and prerendered to static files. It is its own app, so the Fumadocs layouts and styles of the docs app (`apps/docs`) never reach it.

## URLs

- **Production**: <https://den.ai/muxa>.
- **Local**: <http://localhost:8787/muxa> after `bun run preview` in `apps/docs`, which serves the built files of both apps as the host does. `bun run dev` here starts the Vite dev server.

## Commands

```bash
bun run dev    # Vite dev server
bun run build  # prerender the page to dist/client
```

## Base Path

The page is served at `/muxa`, set once in `base-path.ts`. `vite.config.ts` sets Vite's `base` from it, and the page reads it as `import.meta.env.BASE_URL` for its links to the docs.

## Hosting

The app has no Worker of its own. The build of `apps/docs` builds this app too and stages both in `apps/docs/dist/site`, which one deploy of the `muxa-prod` Worker serves (`apps/docs/README.md`).

## What the Page Holds

- A header, one sentence, the editor window, the muxa command with what each word does, and the install command.
- The editor window (`src/components/editor-window.tsx`) shows the sample project: its file tree, the root `package.json` as the open file, an empty preview, and a terminal panel with the simulated screen. The file tree, the editor tabs, the open file, the preview and the panel header are static. The window's files are one array of rows (path, depth, kind) and the open file's text is one constant. `THIRD-PARTY-NOTICES.md` names the projects the window's measures and icons come from, with their licences.
- The simulated screen (`src/components/simulated-screen.tsx`) is a grid of character cells, as a terminal draws it: the boxes are box-drawing characters, and each row is one line of monospace text. The grid fills the panel, as a program redraws to the size of its terminal: the component measures the panel and one cell of its font, and the rules draw each frame for that many columns and rows. The prerendered first frame is 120 columns by 16 rows. The smallest grid is 66 columns by 9 rows, and a panel narrower than that scrolls it sideways.
- It takes keys only while it has focus: `j`, `k` and the arrows select a process, `s` starts it, `x` stops it, `r` restarts it; a click on a process selects it.
- `Page Up` and `Page Down` scroll the output of the selected process, and the mouse wheel does while the pointer is over the output. At the end of the output they scroll the page.
- `z` shows zoom, with the tip line of the real muxa. `Ctrl+A` and then `Tab` go back, as the tip line says, and `Escape` does too, which the real muxa sends to the process.
- `q` opens the quit menu; `j`, `k` and the arrows move its selection, `Enter` runs the selected entry, and `q` or `Escape` closes it. The page has no runner, so its entries do this:
  - `x` Quit and `s` Save and quit close the screen, and the terminal shows one line on how to start again; `Enter` or a click starts muxa again as at the first start.
  - `d` Detach closes the screen with muxa's line on the processes that keep running; `Enter` or a click opens the screen on them again, each as it was.
  - `r` Switch project is drawn dim and does nothing, since there is no other runner.
- Left out, and not in the help line: copy mode, the list of all commands, switch project, and typing into a process.

## The Rules of the Simulated Screen

`src/simulated-screen/` holds them as plain TypeScript, with no React and no DOM; the component only draws a frame's rows, and sends keys, the cell of a click and the rows of a wheel.

- `styled-text.ts`: a row of text with its colours, the colours of the real muxa screen, and the cells of the grid: how a line is cut to its pane or goes on in the next row, how a box is drawn, and how a colour is dimmed behind a menu.
- `sample-project.ts`: the sample project, muxa's rule for the process list title, the lines each process prints at a start and a stop, and the requests `api:dev` has answered by the first frame.
- `screen.ts`: the state with the size of the grid, what each key does (`keyAction`), what an action changes (`act`), and the frame the screen shows (`frame`): the rows of the grid, what a click on a cell does, and the cells where the wheel scrolls. An action that changes nothing returns the same state, so the component leaves that key or wheel to the browser. The help line is built from the list of keys, so it names only keys that work.

The screen's styles are in `src/styles/simulated-screen.css`. Its line height is the font's own, so the vertical lines of two rows join.

The first frame is in the prerendered HTML, so the page shows the screen before its script loads.

## Tests

- `src/simulated-screen/*.test.ts`: unit tests of the rules, an action in and the screen's text out. The root `bun run test` runs them as the `web` project.
- `packages/muxa/tests/integration/e2e/product-page-screen.test.ts` starts the real muxa in a pseudo-terminal and compares its screen with the simulated screen's frame; its first comment lists the parts it compares. For it, `packages/muxa/tsconfig.json` includes `src/simulated-screen/*.ts`, which also fails the typecheck when a file there uses the DOM.
- `apps/docs/e2e/site.test.ts` checks the built page over HTTP, with the docs.
