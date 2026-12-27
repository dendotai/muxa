# Unit tests

Unit tests run 100% of the code: every line, function and branch of every source file ([ADR 0015](../../docs/adr/0015-unit-tests-run-all-code.md)). They run in Vitest; the docs site's e2e browser tests in `apps/docs/e2e/browser/` stay on Playwright.

The root `vitest.config.ts` spreads `unitTests()` of [`unit-tests.ts`](unit-tests.ts), for every project in it. `bun run test` at the root checks the 100%, so it runs before each push and in each PR. A run of one project or one file (`bunx vitest run packages/muxa/tests/unit/shell.test.ts`) checks nothing, because the check starts with `--coverage` and needs every test.

## What counts

- Every source file that `source` in `vitest.config.ts` matches counts, and a new file there counts by itself.
- Generated files, tests with their fixtures, and config files do not count. `unit-tests.ts` holds the names left out; `leftOut` adds the repo's own.
- The integration tests start the built `packages/muxa/dist/index.js`. `built` names it, and its source map turns what ran into lines of `src/`.
- A process that a signal ends counts nothing. A test that ends muxa with a signal passes it `exitOnSignal` (`packages/muxa/tests/helpers/constants.ts`).
- A script that a test starts as a program counts when it runs from its own place with Node (`process.execPath`) and gets the test's environment. A copy of the script in a temporary directory counts nothing, so a script takes the directory it works on as an input.
- The scripts run under `bun` in real use and under Node in the tests, so they use no call that only Bun has.
- A file that Vitest cannot read fails the check. Vitest itself leaves such a file out and stays green.

## A line that no test runs

The check names the file, the count and the lines. In this order:

- Write the test of the behaviour that needs the line. A test that only runs the code proves nothing.
- Keep safety code: a fallback, a limit on steps, an answer to a missing or broken input. Write the test that makes the state. "No test reaches it" and "the types say it cannot be" are no proof.
- Delete the line only when nothing can reach it. A comment that skips code (`v8 ignore`) fails the check.
- A value that the types call possibly missing, and that the code itself shows is always there, takes a cast (`as string`) in place of a fallback, with a comment when the code beside it does not show why.
- Code of the docs site that needs a real browser (layout, pointer, clipboard) gets its unit test in Chromium: a file named `*.browser.test.tsx`.
- Write an exception, for two reasons only: the code just connects parts, or it needs a real outside service.

## Exceptions

`exceptions` in `vitest.config.ts`, an option of `unitTests()`, is the one list:

```ts
exceptions: {
  "apps/docs/src/router.tsx": {
    reason: "connects parts",
    test: "apps/docs/e2e/browser/pages.spec.ts",
    lines: 1,
    functions: 1,
  },
},
```

`test` is the file of the HTTP or browser test that covers the code. The numbers are exact: the check fails when the file gets worse and when it gets better, so the list only shrinks.

A PR that adds an exception, raises a number, or leaves out more files gets the label `needs-human` and waits for an explicit yes. The `unit-test-exceptions` job of `test.yml` finds it with `longer-exceptions.mjs`.

## A program that a test starts

A test that needs a fake program (a `gh` that answers from a file) writes it with `writeProgram` of [`programs.mjs`](programs.mjs), never with `writeFileSync` and `chmodSync`: macOS checks each new program file at its first start, which takes over 100 ms, and `writeProgram` keeps one file per text for the whole run. What differs per test goes to the program through its environment, because another text is another file. A test file that starts many programs runs its tests beside each other: `describe.concurrent`, with `runProgram` in place of `spawnSync`.

The tests of `packages/muxa` import nothing from `checks/`, so they write their fake programs themselves.

## A warning in a test

A test fails when it prints a `console.warn` or a `console.error` that nothing expects, because a warning in a green run is read by no one: Vitest hides it when an agent runs the tests. [`vitest.setup.ts`](vitest.setup.ts) does it in every project, through `failOnWarnings()` of [`unit-tests.ts`](unit-tests.ts), which each project spreads, because Vitest hands a project none of the root's setup files. In this order:

- Fix the cause: the code, or a test that hands it data the app never gets.
- When the test is about the warning, replace the call and check it: `const logged = vi.spyOn(console, "error").mockImplementation(() => {})`, then `expect(logged)`.
- When a library logs what a test does on purpose, pass the line to the project's `failOnWarnings([{ text, reason }])`. `text` is a part of the line, long enough to match no other warning. A listed line passes in every test of the project, so a line of the project's own code is never listed.

It does not see what Node prints itself (`ExperimentalWarning`), or the output of a program that a test starts, such as muxa in the integration tests.

## The home and the temporary directory

[`home-of-the-run.mjs`](home-of-the-run.mjs) gives the tests and every program they start an empty home directory, in the run's temporary directory, and takes away the `XDG_*` variables. So no test writes to the developer's home, and no setting of the developer changes a test. `packages/muxa/tests/clean-up-after-run.ts` fails a run whose tests still wrote muxa's or dekit's files there, as a test can that sets a home of its own.

[`one-temporary-directory.ts`](one-temporary-directory.ts) points `TMPDIR` at one directory per run and deletes it at the end. A test calls `mkdtempSync(join(tmpdir(), "…"))` and needs no cleanup, and a failed test leaves nothing behind. A run stopped by force cannot delete its directory, so the next run does.

dekit keeps its list of runners under `TMPDIR` too, so a runner that a test starts is in no list of the developer's own. `packages/muxa/tests/clean-up-after-run.ts` stops the runners a run leaves, before the directory is deleted.
