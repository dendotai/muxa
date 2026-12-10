# muxa Product Page

The product page for muxa, built with [TanStack Start](https://tanstack.com/start) and prerendered to static files. It is its own app, so the Fumadocs layouts and styles of the docs app (`apps/docs`) never reach it.

## URLs

- **Production**: <https://den.ai/muxa>.
- **Local**: <http://localhost:8787/muxa> after `bun run preview` in `apps/docs`, which serves the built files of both apps as the host does. `bun run dev` here starts the Vite dev server.

## Commands

```bash
bun run dev    # Vite dev server
bun run build  # write the generated modules, then prerender the page to dist/client
```

## Base Path

The page is served at `/muxa`, set once in `base-path.ts`. `vite.config.ts` sets Vite's `base` from it, and the page reads it as `import.meta.env.BASE_URL` for its links to the docs.

## Hosting

The app has no Worker of its own. The build of `apps/docs` builds this app too and stages both in `apps/docs/dist/site`, which one deploy of the `muxa-prod` Worker serves (`apps/docs/README.md`).

## What the Page Holds

- A header and the hero, which fill the first screen, and under them the command line with what each word does. The editor window lies over the page, and is closed at the load of the page.
- The hero (`src/routes/index.tsx`) is the sentence, the muxa command, two buttons and the install command, centred in the first screen.
  - The command is text, in one line, each word in the colour the explained command gives it. It shows the text of the command line's store, so an edit of the command shows here too.
  - "Show me" opens the editor window over the page and starts the demo (see "The Demo"). "Read the docs" is a link to the docs.
  - The prerendered HTML holds the hero.
- The editor window (`src/components/editor-window.tsx`) shows the sample project: its file tree, one open file, the preview with the shop, a terminal panel with the simulated screen, and a status bar. `THIRD-PARTY-NOTICES.md` names the projects the window's measures and icons come from, with their licences.
  - The window has three states, which the page holds as one state: closed, open and small.
    - Closed: the window is not shown. It is in the page all the same, hidden, the prerendered HTML included, so its programs start once with the page and each store keeps its state while the window is closed. A window drawn only while it is open would start the shop's script anew at each opening, without the scripts of the files saved before.
    - Open: the window covers the whole page, with no frame, and the page under it neither scrolls nor takes the pointer or the keyboard. It is a `dialog` with `aria-modal`. The focus goes to the window as it opens, and back to "Show me" as it closes.
    - Small: the same window in the bottom right corner of the page, 24 pixels from its edges, in a frame. It is laid out at 1120 by 700 pixels and drawn at 0.375 of that size, 420 pixels wide. The whole of it is one button, "Open the editor window", and nothing inside it takes the pointer or the keyboard. The hero behind it works.
  - A click on a file of the tree opens it: its row is the selected one, and the editor tab and the line above the text name it. A click on a directory collapses or expands it. With the keyboard, `Tab` reaches one row of the tree, the arrow keys move between rows and expand or collapse a directory, and `Enter` or `Space` does what a click does.
  - A directory of the tree has a folder after its chevron, open or closed as the directory is, and each level stands 16 pixels deeper than the one above, so a file's glyph stands under the folder of a directory beside it.
  - A file has the glyph of its type in the tree, in the editor tab and in the line above the text: TypeScript, React for `.tsx` and braces for JSON, each in a tint of the page's palette. Any other file has the outline of a page; a Compose file, which is known by its name (`compose.yaml`, `docker-compose.yml` and the like), has it in its own tint. `fileKind` in `src/sample-project/file-kind.ts` tells the kind, and the status bar names its language by it, `Compose` for a Compose file. A row has one guide for each directory above it: the guide of the expanded directory that holds the focused row or the open file, or is it, shows always, and the others show at 40% of its colour while the pointer is over the tree, as the tree of a desktop editor has it (`src/vs/base/browser/ui/tree/abstractTree.ts`). A row under the pointer has `--hover-ground`, a faint tint of the text colour that every hover ground of the window takes, weaker than the ground of the selected row.
  - The editor holds one file at a time, with its line numbers, and a visitor edits its text: a text field lies under the coloured lines, with the same font, padding and wrapping, so the caret sits on the character it edits. `Tab` inserts two spaces, and `Escape` and then `Tab` moves the focus on, which a hint tells a screen reader. `Enter` keeps the indent of the line. Undo, redo, copy and paste are the browser's own.
  - A visitor's typing changes the file's text in the editor only, and the file is unsaved: it has a dot on its row of the tree and on its tab, where the close mark shows under the pointer. A save writes the editor's text to the sample project's disk, and every program reads the saved text (see "What a Save Does"). A file is saved by:
    - `Cmd+S` or `Ctrl+S` with the focus anywhere in the editor window, for the open file. The window keeps the key from the browser, with or without an unsaved text, so the browser's dialog for saving a page does not open. Outside the window the key is the browser's.
    - The Save item of the status bar, for a visitor with no keyboard.
  - Nothing else saves a file: no time that passes, and no other file that opens. A file with unsaved text keeps that text and its dot while another file is open and after the close mark of its tab, and has it again when it opens.
  - The close mark of the editor's tab closes the file.
  - The preview pane has no tab: its top row, as high as the editor's tab strip and on the same ground, holds back, reload and the address, and the shop's page starts under it.
  - The window's bar has the three buttons of a macOS window, at their size and gap there, in the colours of the buttons there, which are not the page's palette; a button that reacts to nothing is grey, as the second one is while the window is the whole screen. The pointer over any of them shows the mark of each, and a pressed one is darker. Each is a button:
    - The red one, "Close", closes the window.
    - The yellow one, "Minimize", makes the window small.
    - The green one, "Full screen", makes the window the whole screen, and a second press or the browser's own key brings it back to the open window. Where the browser gives an element no full screen (Safari on an iPhone, an embedded browser), it is dimmed, with `aria-disabled`, and reacts to no press: the open window covers the whole page there already.
    - `Escape` does not close the window, since the editor, the simulated screen and the browser's full screen each have a use for it.
  - The bar's middle holds the title, the name of the sample project, and its right end the button of the demo (see "The Demo").
  - The side bar's title, with a line under it at the height of the line under the editor's tab strip, the section header and the panel header are decoration and react to nothing. The preview's address is text that follows the page the preview shows, and takes no typing.
  - The window is as large as the viewport, and a visitor resizes its parts, for the visit only:
    - Three dividers: between the side bar and the editor area, between the editor pane and the preview pane, and between the editor area and the panel. A divider takes no room: its hit area is 7 pixels wide over the border between the two parts, and that border shows in the accent colour under the pointer, with the focus and during a drag.
    - Each divider is a `separator` that takes the keyboard: the arrow keys move it by 16 pixels, with `Shift` by 64, `Home` and `End` go to its smallest and largest size, and `Enter` or a double click puts it back at its default.
    - In a viewport of another size, the side bar keeps its width, the split keeps its ratio, the panel and the status bar keep their height, and the editor area takes the rest. A part gives way only where another would fall under its minimum, and has its chosen size again when there is room.
    - The limits are in `src/components/editor-window-sizes.ts`, as plain functions with their tests beside them: the sizes a visitor chose and the width and height of the window in, the size of each part with its minimum and maximum out. The side bar collapses when it is dragged under half its minimum, and a drag from the window's edge brings it back. The panel takes whole rows of the simulated screen, and no fewer than the smallest grid that the screen draws whole.
    - `src/components/use-editor-window-sizes.ts` holds the sizes as state, measures the window, which is the viewport while the window is open and its fixed layout size while it is small, and gives each divider its attributes and listeners. The sizes reach the styles as custom properties on the window, and the prerendered HTML has the default sizes.
    - At a page width of 640 pixels or less there are no dividers (see "Narrow Screens").
  - The first frame has the root `package.json` open, `api` collapsed and every other directory expanded. A tree longer than the side bar scrolls.
- The status bar (`src/components/status-bar.tsx`) is 22 pixels high, across the window's bottom. An item that reacts is a button, and any other is text.
  - Errors: an icon and the count of the errors the shop's files have now, 0 or 1, since the compiler stops at the first: a text that does not compile, or the last error the script threw. With an error it is in the failed colour, and a click opens the error's file at its line and column, as the place in the error over the shop does. An error that names no file is text.
  - Processes: `3 running`, or `2 running, 1 stopped`, from the simulated screen. A click gives the simulated screen the keyboard.
  - The caret of the open file as `Ln 5, Col 12`, with `(8 selected)` for a selection, then `Spaces: 2` and the language of the file. None of the three shows while no file is open.
  - Save, with the name of the open file as its accessible name, saves that file. It is dimmed, with `aria-disabled`, while the file has no unsaved text or no file is open.
  - Reset makes the sample project as the page first showed it: `resetSampleProject()` in `src/sample-project/reset.ts` gives every file the text it started with, in the editor and saved, the command line its first command, the preview its first page with the shop's first database, and the simulated screen a new start, in this order, so nothing the first three print stays on the screen. The window's sizes, the open file and the tree stay. It stands on a ground of its own, the one item of the bar that does, since it changes every file. The button is dimmed, with `aria-disabled`, while `isFirstSampleProject()` tells that nothing differs.
  - In a narrow window the items go in this order: the indent, the language, the caret, the processes. The errors, Save and Reset stay.
- The sample project's files are `src/sample-project/files.ts`: one array of `{ path, text }`, in the order of the file tree. `files.test.ts` beside it checks that the root `dev` script is the page's muxa command, that each package the command names has a `dev` script, that the files agree with what the simulated screen prints, and that no file of the shop is longer than 50 lines or has a line longer than the 66 characters the editor pane shows at the window's first size.
- The texts are `src/sample-project/edits.ts`: `sampleProjectEdits` holds, for each file by its path, the text in the editor (`text`, `setText`) and the saved text (`savedText`). `save` makes the editor's text the saved one, and `writeFile` sets both, as a program that writes the file does. `isUnsaved` tells whether the two differ, and `isModified` whether either differs from the text the file started with. `reset` restores both for every file. `subscribe` calls a listener with the path of each change of a text in the editor, and `subscribeSaves` with the path of each change of a saved text and whether a reset made it: whatever reacts to a file listens to the saves. `useSampleProjectEdits()` is the store for a component that draws again at each change.
- The `dev` script of the root `package.json` and the command line are one command, as in a real project: a save of the file sets the command line, and an edit of the command line writes the file.
  - `src/sample-project/dev-script.ts` holds the rules as plain TypeScript, with no React and no DOM: `readDevScript` gives the `scripts.dev` string of a `package.json` text as a shell gets it, `writeDevScript` puts a command in its place and leaves every other character of the text, and `devScriptJson` writes a command as a JSON string.
  - The command line shows the script with the quotes the file has. The file takes a command's double quotes as single quotes, as a person writes a script; a command with a single quote or a backslash keeps its double quotes, escaped as `\"`.
  - `linkDevScript()` in `src/sample-project/dev-script-link.ts` subscribes to both stores, and an effect of the page starts it, so the prerendered HTML has the first frame of both. The side a change came from keeps its text: the command line keeps its double quotes while a visitor types there, and shows the file's quotes after the next save of the script.
  - An edit of the command line puts the script into the file's text in the editor and saves the file. Unsaved edits of the file are in that text, so they are saved with it.
  - While the saved text of the root `package.json` is no valid JSON or has no `scripts.dev` string, the command line keeps its text, and while the text in the editor is such a text, an edit of the command line leaves the file. The link goes on from the file's script once it has one again.
- The colours of a file's text come from `highlight(path, text)` in `src/sample-project/highlight.ts`, which returns each line as tokens of `{ text, color? }`. The highlighter is [Shiki](https://shiki.style), with its JavaScript regex engine, the grammars for JSON, YAML, TypeScript and TSX, and the `github-dark-default` theme. A token in the theme's own text colour has no `color` and takes the page's, and the theme's background is not used.
  - The script the page starts with holds no highlighter. `bun run generate` runs `scripts/build-time-tokens.ts`, which colours every file of the sample project and writes the tokens to `src/sample-project/build-time-tokens.gen.ts`, a file git ignores. `highlight` returns these for a file whose text is unchanged, so the prerendered HTML holds the coloured first file, and a click on another file shows its colours at once.
  - The first focus of the editor calls `loadHighlighter()`, which imports `shiki-tokens.ts`, the one module that imports Shiki, as a chunk of its own, and colours each file once, so the patterns of the grammars that those files use are compiled before an edit. From then on `highlight` colours an edited text at each change. Until then an edited text is in the plain text colour.
- The simulated screen (`src/components/simulated-screen.tsx`) is a grid of character cells, as a terminal draws it: the boxes are box-drawing characters, and each row is one line of monospace text. The grid fills the panel, as a program redraws to the size of its terminal: the component measures the panel and one cell of its font, and the rules draw each frame for that many columns and rows. The prerendered first frame is 120 columns by 16 rows. The smallest grid is 36 columns by 8 rows, and a panel narrower than that scrolls it sideways.
- Every item of the help line is a button that does what its key does, drawn as the text it is, for a visitor with no keyboard. So are the tip line of zoom, which leaves zoom, and the entries of the quit menu; a click beside the quit menu closes it. A finger that drags over the output scrolls it, and at the end of the output the page.
- It takes keys only while it has focus. One of its two panes has the keys, the process list at the start, and its box is the one drawn as focused. `Ctrl+A` and then `Tab` gives the keys to the other pane, and so does a press of the mouse on it.
- With the keys in the process list: `j`, `k` and the arrows select a process, `s` starts it, `x` stops it, `r` restarts it; a click on a process selects it. `Page Up` and `Page Down` scroll the output of the selected process, and `End` shows its end.
- With the keys in the output, the cursor of the process shows, and every key but `Ctrl+A` is left to the browser: the real muxa sends it to the process, and the page types into none.
- After `Ctrl+A` the help line names the keys that can follow: `Tab`, `j` and `k` for the next and the previous process, `h` and `l` for the process list and the output, `z` for zoom, `[` for copy mode, `d` for Detach and `q` for the quit menu. Any other key, or a second `Ctrl+A`, ends it.
- The mouse wheel scrolls the output while the pointer is over it, whichever pane has the keys. At the end of the output the wheel and `Page Up` or `Page Down` scroll the page.
- Copy mode selects text of the output and copies it, as in the real muxa (dekit):
  - `v` in the process list or `Ctrl+A` and then `[` starts it, and so does a drag of the mouse over the output. It holds the output as it was, while the process prints on, and shows `COPY` at the top right of the pane, with the count of rows it is scrolled back.
  - `h`, `j`, `k`, `l` and the arrows move the cursor, which starts on the bottom row of the pane. `v` starts the selection at the cursor, and the selection then ends where the cursor is, with whole rows between its two ends. `Page Up`, `Page Down`, `End` and the wheel scroll.
  - A drag selects from the pressed cell to the cell under the pointer. On the top or the bottom row of the pane it scrolls the output a row, and again each 50 ms while the pointer rests there; outside the pane it goes on from the nearest cell of the pane's edge. A press in copy mode puts the cursor on that cell, and the selection is gone.
  - `c` copies the selection with `navigator.clipboard.writeText` and leaves copy mode; `Escape` leaves it with no copy. The copied text is what the real muxa copies: only the rows the pane shows, each up to the end of its text, and no line break where a line goes on in the next row.
  - Copy mode belongs to its process: another selected process is not in it, and the first is again when it is selected.
  - The browser selects no text of the screen. A finger scrolls the output, so only a mouse or the keys select.
- `z` shows zoom, with the tip line of the real muxa. `Ctrl+A` and then `Tab` go back, as the tip line says, and `Escape` does too, which the real muxa sends to the process. The process list has the keys after zoom.
- `q` opens the quit menu; `j`, `k` and the arrows move its selection, `Enter` runs the selected entry, and `q` or `Escape` closes it. The page has no runner, so its entries do this:
  - `x` Quit and `s` Save and quit close the screen, and the terminal shows one line on how to start again; `Enter` or a click starts muxa again as at the first start.
  - `d` Detach closes the screen with muxa's line on the processes that keep running; `Enter` or a click opens the screen on them again, each as it was.
  - `r` Switch project is drawn dim and does nothing, since there is no other runner.
- Left out: the top line of the real muxa, with the menu icon and the project name, so the boxes start at the first row.
- Left out, and not in the help line: the list of all commands, switch project, the help window, the keys after `Ctrl+A` and then `t`, the scroll keys with `Ctrl`, and typing into a process.
- From 90 columns on the help line is one row, which the box cuts at its edge as the real muxa does; with the keys in the process list it needs 107 columns to show whole. An item that is cut away has no button.

## The Demo

"Show me" opens the editor window and plays a demo inside it: seven steps, each with one sentence, that do what a visitor can do there.

- The steps, each with its caption:
  - The Reset of the status bar: "One command runs the api, the web server and the database."
  - The mug's page opens in the preview: "Open a product: web and api print each request."
  - The preview goes back to the list, and `db` is selected and stopped, as the keys `j`, `j` and `x` do: "Stop the database." The list comes first, since a page load shows it only while the database runs.
  - The `+` of the mug is pressed, and `api:dev` is selected: "The shop cannot add to the cart, and api prints why."
  - `db` is selected and restarted, as `r` does, the `+` of the mug is pressed again, and `api:dev` is selected: "Start it again, and the cart works."
  - `web/src/components/Header.tsx` opens, the shop's title gets ", edited live" character by character, `web:dev` is selected, and the file is saved: "Edit a file and save: the page updates, and web prints the hot reload."
  - "Now you try. Everything here reacts."
- Each act goes through the store call a visitor's act goes through: `open` and `back` of the preview, `dispatch` of the simulated screen, `setText` and `save` of the edits, and `resetSampleProject()`.
  - The one exception is `+`, which only the shop's own script answers: the player calls `pressAddToCart`, and the page's one (`src/components/page-demo.ts`) finds the button of the product in the preview's shadow root and calls its `click()`. So the shop sends the request and shows its own result: "Could not add the mug" in the fourth step, and `Cart (1)` in the fifth.
- While the demo plays, the window's bar shows the count of the step and its caption in the title's place, and "Stop demo" at its right end. Once the demo ended or was stopped, the title is the project's name again, and the button is "Play demo", which starts the demo from its first step.
- A press of the pointer or of a key inside the window, anywhere but on the demo's buttons, stops the demo at once, and so do the red and the yellow button. Everything stays as it is at that moment: typed characters stay unsaved.
- The pace: an act comes 500 ms after the one before it, a typed character 60 ms after the one before it, and the next step 1.8 s after the last act of a step. The last caption stays 1.8 s.
- With `prefers-reduced-motion: reduce` the demo does not go on by itself: the bar has a "Next" button, and each press runs one step at once, with the whole text typed at once. The last caption stays until the demo is stopped.
- In a window that scrolls its parts, as on a phone, each step scrolls to the part it changes: the editor, the preview or the panel.
- `src/demo/` holds the rules as plain TypeScript, with no React and no DOM:
  - `steps.ts`: `demoSteps`, the steps as data: the caption, the part of the window, and the acts.
  - `player.ts`: `createDemoPlayer` takes the steps, the stores with the press of `+`, a timer and whether the visitor asked for reduced motion, and returns `play`, `next`, `stop`, the state (`get`, `subscribe`) and the steps.
- `src/components/page-demo.ts` is the page's one player, on the page's stores and the browser's timer. The editor window draws the caption and the buttons from its state, stops it on a visitor's press or key, and gives it the way to open a file, since the open file is the window's own state.

## The Preview

The preview pane runs the shop of the sample project: real React, drawn by the texts of the files in `web/src` as the visitor saved them, with a simulation in place of the web server, the api and the database. The page is static, so nothing of the shop leaves the browser.

- The shop has four products and four kinds of page: the list at `/`, a product at `/products/<id>`, the cart at `/cart`, and the confirmation at `/orders/<number>`. A link is a page load, and so are the bar's back and reload; `+`, "Add to cart", "Remove" and "Place order" each send one request. No timer sends any.
- The shop's source is laid out as a small React app: `App.tsx` picks the page and holds the layout, `api.ts` has the types and the request to the api, `hooks/` the state (`useShop` loads the products and the cart, `useCart` is what the buttons do), `components/` the header and the product card, and `pages/` one file for each kind of page. Every state is a hook that `App` calls, and the other components keep none: an edit gives them a new function, so React would start a state of theirs again.
- `src/sample-project/` holds the rules as plain TypeScript, with no DOM:
  - `shop.ts`: what the database holds, and `answer`, which takes a request and which programs run, and returns the response, the shop after it, and the line each program prints. `servePage` does the same for a page load.
  - `preview.ts`: `createPreview` is the preview as a browser: the history of paths, `open`, `back`, `reload`, `reset`, and the `fetch` the shop's script calls. The page's one preview is `shopPreview` in `shop-preview.ts`. `runtimeOf` gives that script its `fetch`, `location` and `history`. The milliseconds in a line of the web server come from a fixed list.
  - `run-app.ts`: `loadApp` runs the compiled files with those globals and the page's own React, from `web/src/App.tsx` on, and returns the `App` it exports. `firstDrawError` calls `App` once outside any page and returns the error it throws.
    - `resolveImport` finds what an import names, as Vite does: `react` and `react/jsx-runtime` by name, and a file of `web/src` by its path from the importing file (`./`, `../`), with or without `.ts` or `.tsx`, or as a directory with an `index` file.
    - A file runs once, at its first import, as a CommonJS module does. Two files that import each other do not hang: the one that runs second gets what the first has exported so far.
    - Each file runs under its own path, so `appErrorOf` gives an error the script threw the file and the line that its stack names first, and no file when it names none. The compiler keeps each line in its place and no column, so such an error has no column.
  - `compile-app.ts`: `compileApp` turns the texts into scripts with [Sucrase](https://github.com/alangpierce/sucrase): `web/src/App.tsx` and each file it reaches through its imports, each on its own, a file again only when its text changed. The first error ends it, with its file, line and column: a text that does not parse, or an import of a file or a package the shop does not have ("Cannot find module './components/Nope'", at the name in the importing file). An import of types alone is gone after the compiler, so it is not looked up. Sucrase checks no types, and lets some texts through that are no script; for one of these the error is the browser's, with the file and no place. It is the one module that imports the compiler.
  - `live-app.ts`: which script draws the page as the visitor saves. A new script takes the place of the last at once and keeps the page's state, with no request. One that calls other hooks gets a page load. One that throws gives way to the last script that drew a page.
  - `live-shop.ts`: `createLiveShop` holds the error of the saved files and the error the preview shows, and `followSaves` compiles the shop at each save of a file in `web/src`, gives the script to `live-app.ts`, and prints the web server's line.
  - `edit-lines.ts`: `editLines` takes the path of a saved file, which programs run, and whether the text compiled, and returns the lines the programs print (see "What a Save Does").
  - `code-frame.ts`: `codeFrame` gives the line an error names with the two lines above and below it and the place of the caret, and `offsetAt` the place of a line and column in a text.
  - `static-page.ts`: `staticPage` gives the HTML of a page once its requests are answered, with no DOM, for the build and the tests.
- What each stopped program does:
  - The database: the api prints the connection error and the request with 500. A page load shows the shop's error page, and `+` shows "Could not add the mug".
  - The api: a request gets no answer, so `fetch` rejects, and the shop shows the same two texts with "Failed to fetch".
  - The web server: a page load shows "This site can't be reached", and a request of a page that is still open gets no answer, since it goes through the web server.
  - A page keeps what it shows until the next page load. A program that the command line leaves out is a stopped one, and a program is known by what its process runs, whatever its tab name.
- `src/components/preview.tsx` draws the bar and the page. The page is in a shadow root, so no style of the product page reaches the shop and none of the shop's (`src/styles/shop.css`) leaves it.
- The script the page starts with holds no compiler. `bun run generate` runs `scripts/build-time-app.ts`, which compiles the shop's files and writes the scripts and the HTML of the shop's first page to `src/sample-project/build-time-app.gen.ts`, a file git ignores. The prerendered HTML holds that first page in a `<template shadowrootmode="open">`, which takes no click. The running shop takes its place once it has drawn the same page; its first requests print nothing, since the first frame of the simulated screen holds their lines.
- The first save of a changed file in `web/src` imports `compile-app.ts` as a chunk of its own. The files with the texts they were written with need no compiler again.

## What a Save Does

Every file takes edits, and a save of one does what it does in a real project. Nothing here happens while a visitor types.

- A file in `web/src`, with the web server running:
  - When the shop compiles, the preview draws it, and the web server prints Vite's line with the saved file, `[vite] (client) hmr update /src/components/ProductCard.tsx`, once for each state of the texts that differs from the last it printed for. A file that `web/src/App.tsx` does not reach prints nothing.
  - When it does not compile, the last shop that drew stays, and the web server prints one line with the file of the error, `[vite] Internal server error: src/pages/CartPage.tsx:13:7: <message>`, once for each error that differs from the last.
  - A component other than `App` that throws as it draws loses the page: the preview loads the page again, and after a second throw it loads it with the last scripts that drew.
  - With the web server stopped, nothing prints and the open page hears of no save; the next page load takes the new scripts, or shows the error of a text that does not compile.
- `api/src/server.ts`: the api prints what `tsx watch` prints, `[tsx] change in ./src/server.ts Restarting...`, and the lines of its start again, with the connection error while the database is stopped. `linkServerEdits()` in `src/sample-project/server-edits-link.ts` does it, and an effect of the page starts it. The text is not compiled, and the api answers as before.
- `web/package.json`, `api/package.json` and `compose.yaml`: no program of the sample project watches them, so nothing prints. The root `package.json` is the command line (above).
- Left out: the time of day that Vite and tsx print before a line, and the clearing of the screen that `tsx watch` does before a restart.

An error of the shop's script shows over the shop, as a dev server shows it (`src/components/preview-error.tsx`, `src/styles/preview-error.css`):

- "Failed to compile" for a text that does not compile, and "Runtime error" for an error the script throws as it draws, in an effect, in a click, or after an answer. Under the heading are the message, the file with the line and column where they are known, and the lines of the file around that line, with a caret under the column.
- A click on the place opens that file in the editor, expands its directories in the tree, and puts the caret there. An error whose stack names no file of the shop shows no place.
- The error goes away with the next text that compiles and draws, and with its close button. It covers the page only, so the address, back and reload stay in reach. The shop's page scrolls inside the preview, under the error.
- It lies in a shadow root of its own inside the preview's, so the shop's styles do not reach it, and it takes the product page's colours.
- An error that the script throws outside a draw is known by the file's name in its stack. A value thrown that is no `Error` has no stack, so it is not caught, and neither is a loop that never ends.

## Narrow Screens

The page works on a phone, at 375 pixels wide and narrower. What changes, and where:

- At a page width of 640 pixels or less (`src/styles/page.css`, `src/styles/editor-window.css`):
  - The page has 12 pixels at its sides, and the sentence is 26 pixels high. The hero's command goes on in the next line, and its two buttons stand in one row where they fit and one under the other where they do not.
  - The parts of the open editor window lie one under the other, each as wide as the window: the files, the editor, the preview, the panel, and the status bar. The window scrolls them inside itself, over the page, under its bar, which stays at the top. A caption of the demo goes on in the next line of the bar. No divider is dragged: a drag between two parts would take the finger that scrolls the window.
  - The small window is the top of that window, 45% of the page wide and one and a half times as high as wide.
  - The files are the tree as it is on a wide page, under the row with the project's name alone, in a height of 180 pixels, which is six rows for a finger. The tree scrolls in that height, and shows the row of the open file at the load of the page and when another file opens.
  - The editor is 11 lines high and holds 44 characters a line at 375 pixels, with a narrower room for the line numbers.
  - The preview's page is 280 pixels high, with the shop at its own size.
  - The panel is 13 rows high.
- With a coarse pointer, at any width: a row of the tree is 30 pixels high, and the preview's buttons are 32 pixels. At 640 pixels or less the status bar is 32 pixels high too, so Save and Reset are.
- The simulated screen under 90 columns (`narrowColumns` in `src/simulated-screen/screen.ts`) leaves the real muxa's layout, which has no room there. From 90 columns on every cell is the real one's.
  - The process list is as wide as its longest row: a space, the longest tab name, and the room of `DOWN`, inside its border. That is 16 cells for `api:dev`, against the real 30, and the output has the rest.
  - The help line goes on in the next row before an item that does not fit, so no item is cut. Its rows come out of the panes.
  - The quit menu has the keys and the names of its entries, and not what each does.
- The shop in a preview of 240 pixels or less (`src/styles/shop.css`) has smaller pictures, still square, and less room around its cards.
- The status bar drops its items by its own width (above), and on a phone shows the errors, the processes, Save and Reset.
- The explained command is a list under a command that wraps: a word in at most 45% of the width, and its text beside it.
- iOS enlarges the page at the focus of a field whose font is under 16 pixels. For iOS alone (`@supports (-webkit-touch-callout: none)`), the editor's field and the command's field have a font of 16 pixels and are scaled down to the size of the coloured text over them, so the page keeps its size and a visitor can still zoom it.

## The Command Line

The command line under the first screen is a field (`src/components/explained-command.tsx`). The page reads what a visitor types with muxa's own parser, and the process list of the simulated screen follows it.

- The page imports `parseArguments` and `shellWords` from `packages/muxa/src/parser.ts` and `shell.ts`, which run in a browser as they are. `tsconfig.json` includes the two files, so its `rootDir` is the repo root.
- `src/command-line/` holds the rules as plain TypeScript, with no React and no DOM:
  - `command-line.ts`: `readCommandLine` turns the text into its words, each with a kind and a text on what it does, and into the processes it starts in the sample project, an error, or what the command does in the real muxa when it starts no process.
  - `figure.ts`: the measures of the figure, counted in characters of the command: where each word's middle is, which side and row its text takes, and the room each side needs for its widest text.
  - `store.ts`: `commandLine`, the one store of the text (`get`, `set`, `reset`, `subscribe`), with its reading and the last reading that starts processes.
- A wrong command shows muxa's own error text under it. The page words a text itself for what only it can check: a command that does not start with `muxa`, an open quote, and a package, a script or a Compose service that the sample project lacks. The simulated screen keeps the processes of the last command that starts some.
- A tab name follows muxa's rule for default tab names (`docs/adr/0005-default-tab-names-from-directory-name.md`). muxa's own code for it reads the packages from the disk, so the page has the rule a second time, and `packages/muxa/tests/unit/product-page-command-line.test.ts` compares the two.
- Two processes with one tab name are both listed; the real muxa asks first.
- Left out: the checks muxa makes after it parsed the command (a `--dep` that names no process), and what `--dep`, `--ready` and `-k` do on the screen.
- The field is a `textarea` with transparent text over the same text in coloured words, so each character typed takes the colour of its word.
- The figure needs a width that follows the command, and a container query takes no custom property, so the component writes that width into one rule of its own. On a narrower page the command goes on in the next line and its words are a list.

## The Rules of the Simulated Screen

`src/simulated-screen/` holds them as plain TypeScript, with no React and no DOM; the component only draws a frame's rows, sends keys, the cell of a click, of a press and of a drag, and the rows of a wheel, and writes the copied text to the clipboard.

- `styled-text.ts`: a row of text with its colours, the colours of the real muxa screen, and the cells of the grid: how a line is cut to its pane or goes on in the next row, how a box is drawn, and how a colour is dimmed behind a menu.
- `sample-project.ts`: the sample project, the lines each process prints at a start and a stop, the line of a request (`GET /api/products 200`) and of a page load (`GET /products/mug 200 in 12ms`), and the requests the api and the web server have answered by the first frame. What a process prints follows the command it runs, whatever its tab name; a command the sample project does not know prints only itself, as a shell echoes it.
- `screen.ts`: the state with the processes and the size of the grid, what each key does (`keyAction`), what an action changes (`act`), the text that copy mode copies (`selectedText`), and the frame the screen shows (`frame`): the rows of the grid, what a click on a cell does, and the cells where the wheel scrolls. A press, a drag and a release of the mouse are actions with the cell of the grid. An action that changes nothing returns the same state, so the component leaves that key or wheel to the browser. The help line is built from the list of the keys that work now (in the process list, in the output, in copy mode, after `Ctrl+A`), so it names only keys that work. The action `run` takes the processes of a new command line: a process that runs what one ran before stays as it is under its new tab name, any other starts, and one the command leaves out is gone with its output. The action `print` adds a line to the output of the first running process that runs a program, and `running` tells which programs run.
- `store.ts`: `simulatedScreen`, the one state of the screen (`get`, `dispatch`, `reset`, `subscribe`). The component draws it, and the preview reads `running` from it and prints through it.

The screen's styles are in `src/styles/simulated-screen.css`. Its line height is the font's own, so the vertical lines of two rows join.

The first frame is in the prerendered HTML, hidden with the closed window.

## Tests

- `src/simulated-screen/*.test.ts`: unit tests of the rules, an action in and the screen's text out. `narrow-screen.test.ts` has the rules of a screen under 90 columns at both sides of that width, and the buttons of the screen. `output-pane.test.ts` has the pane with the keys, the keys after `Ctrl+A`, copy mode and the mouse. The root `bun run test` runs them as the `web` project.
- `src/components/editor-window-sizes.test.ts`: unit tests of the limits of a resize and of the parts in a viewport of another size, in the same `web` project.
- `src/demo/player.test.ts`: unit tests of the demo on the stores of a page, with a clock of the test's own: a step in, the stores' state and the printed lines out, with the press of `+` as the request it sends; the pace of the acts and of the typing; a stop in each step, which leaves every store as it is; and the steps by hand with reduced motion.
- `src/command-line/*.test.ts`: unit tests of the command line, a text in and the processes, the error text, the explained words or the figure's measures out.
- `packages/muxa/tests/integration/e2e/product-page-screen.test.ts` starts the real muxa in a pseudo-terminal and compares its screen with the simulated screen's frame; its first comment lists the parts it compares. For it and for the test of the tab names, `packages/muxa/tsconfig.json` includes `src/simulated-screen/*.ts` and `src/command-line/*.ts`, which also fails the typecheck when a file there uses the DOM.
- `src/sample-project/*.test.ts`: unit tests of the sample project's files, of the edits, of the `dev` script with its link to the command line, and of the highlighter, in the same `web` project. That project runs `scripts/build-time-tokens.ts` and `scripts/build-time-app.ts` as its global setup, so the tests need no `generate` first.
  - `shop.test.ts`: an action in, the lines the programs print and the text of the shop's page out, with each program stopped in turn.
  - `compile-app.test.ts`: the texts of the shop's files in, the HTML they draw or the error out, with the file, line and column of a wrong text and of an import of a missing file, each form of an import, and two files that import each other.
  - `edits.test.ts`: typing leaves the saved text, however long the wait, a save changes it for the one file and tells its listeners, and a reset clears an unsaved text. `src/components/status-bar-items.test.ts`: the Save item reacts while the open file has unsaved text.
  - `edit-lines.test.ts`: a saved file in, the lines each program prints out. `server-edits-link.test.ts`: a save of `api/src/server.ts` restarts the api, and typing does not. `live-shop.test.ts`: the hot reload and the error come at a save of a file of the shop, and not as the visitor types.
  - `code-frame.test.ts`: the lines around an error and the place of a caret.
  - `live-app.test.ts`: which script draws the page after an edit, a throw or a lost page.
  - `reset.test.ts`: the reset of each store, and that after a change in every store the reset of the sample project gives each its first state and nothing prints after it.
  - No test runs in a browser, so no test presses a button of the shop: a press is tested as the request it sends.
- `apps/docs/e2e/site.test.ts` checks the built page over HTTP, with the docs.
