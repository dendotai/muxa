## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues (`gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical labels, strings equal to their names, plus the state labels the maintenance workflow manages, and `blocks-release`, which holds back a release. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` at the repo root; ADRs live directly in `docs/adr/`. See `docs/agents/domain.md`.

### Testing

How the tests run, test mode, and the fixture monorepos the tests need. See `docs/agents/testing.md`.

### Implementation

muxa's dependencies, its shared utilities (the `scripts` line number, the confirmation prompt), and when it wraps a command in `sh -c`. See `docs/agents/implementation.md`.

## Version pins

A change that adds a version pin, or moves, renames or reshapes a line a `customManagers` rule in `renovate.json` reads, updates `renovate.json` and `maintenance/updates/renovate-pins.json` in the same commit, because Renovate skips a version pin it cannot find and reports no error. `maintenance/updates/check-renovate.test.mjs` fails when the two disagree, and on a push to `dev` the `dependency-submission` workflow opens a PR for a pin the list lacks, or a `needs-human` issue for a listed pin Renovate no longer finds. What counts as a version pin, and the ones with no update job, are in `maintenance/updates/README.md`.

## Conventions

A decision that looks wrong but is deliberate, whose reason the code does not show, is an ADR: when such a decision is made or discussed, propose to record it (`docs/adr/README.md`).

A new tagged union names its tag field `kind`, never `type`, because one name saves looking it up. A union that has `type` today keeps it: `ParsedCommand` is part of the public parser API, where a rename is a breaking change.

A gap a change would leave goes to the user as a question: fix it now, open an issue, or accept it. For a gap only a rare case reaches (no ordinary use of muxa leads to it), the question recommends accept, because a fix adds code to maintain for a case almost no one reaches. Only an accepted one goes into `docs/limitations.md`, because a gap written down with no issue is fixed by no one.

## Code layout

These rules decide how code is grouped into modules; code is written and reviewed by them. Their reasons are in [ADR 0016](docs/adr/0016-code-layout-and-file-names.md). How `packages/muxa/src` is grouped, how a cycle is fixed, and what lint checks there is in `docs/agents/implementation.md`, "Directory modules".

- A module that fits in one file stays a file; what it does not export is its inside.
- A module that spans several files is a directory whose `index.ts` is its interface. Outside the directory, a file imports only the directory, never a file inside it.
- A directory with no `index.ts` only groups files, and its files are imported one by one: `lib/`, `components/`, `command-explainer/`.
- A test outside a module imports only its `index.ts`; a test of an inner part lives in the module's directory. A test that a test at the interface already covers is deleted.
- An export added to an `index.ts` only so a test can reach it is a fault: the test moves into the directory.

Lint fails on an import cycle, and on an import past a module's `index.ts`. In `packages/muxa` one pattern covers every directory; in `apps/docs`, `biome.json` names each directory, so a new one with an `index.ts` gets its name there in the same change (`checks/lint/README.md`, "Imports").

## File names

Files are named as TanStack's authors name theirs, and lint fails on another form ([ADR 0016](docs/adr/0016-code-layout-and-file-names.md)). Lint does not see a file in the wrong directory, or the name of a directory.

- A component is `OptionsTable.tsx`, in `src/components/`, or in the `-components/` of the one route that uses it. Its test is `OptionsTable.test.tsx`. A file in `components/` with no component of its name takes the form too (`Mdx.tsx`, `Render.fixture.tsx`).
- A hook is `useTheme.ts`, in `src/hooks/`, or in the `-hooks/` of the one route that uses it. A hook that is one part of a larger module stays in the module's file (`usePackageManagerTabs` in `lib/package-manager.ts`).
- Every other file is kebab-case, `markdown-links.ts`, the files of `packages/muxa` included.
- A helper stands in the file of its only user, or in `src/lib/` when several files of one app use it.
- Route files take the router's names.
- A rename that changes only capitals is a `git mv`, because a Mac does not see it as a change.

## Comments

A comment earns its place by adding something the code can't say itself: a reason, a constraint, a deliberate difference. Before writing one, check whether it restates the code or names what a type or an identifier already makes clear; if so, the code reads better without it.

## Line breaks

In a file in this repo, write each paragraph, list item, and comment point on one line, whoever writes it, Claude included; the editor soft-wraps, and no tool in this repo wraps text. Line breaks go between paragraphs, list items, table rows, code blocks, separate comment points, and directive lines (`biome-ignore`, `@ts-expect-error`, JSDoc `@` tags). For comments in TypeScript, JavaScript and CSS, lint fails on a wrapped point and `bun run format:fix` joins it (`checks/lint/README.md`, "Wrapped comments").

## Tests

Unit tests run 100% of the code: every line, function and branch. `bun run test` fails on a line no test runs, and `checks/tests/README.md` says what to do then. A test states a behaviour someone relies on, because a test that only runs the code hides that nothing checks it.

A test that needs a named user calls it `Ada` / `ada@example.com`. How the tests run is in `docs/agents/testing.md`.

A test run uses parallelism: first where it costs nothing (a flag, a config option), then through changes in order of increasing cost, such as tests that own their state, so any worker can run them.

A time written as text (a log line, CLI output, a file) carries its zone, as `localDateTime` in `packages/muxa/src/log-dir/files.ts` writes it.

A browser test of the docs site moves and presses the mouse through Playwright.

Before a PR into `dev`, run the end-to-end tests that fit the change, by file, because no hook runs them: `bunx playwright test e2e/browser/pages.spec.ts` or `bunx vitest run e2e/site.test.ts` in `apps/docs`. A change that no end-to-end test reaches (docs outside the site, a unit test) runs none.

## Commands

Document every `package.json` script in the nearest README, or `CONTRIBUTING.md` for a root script: one line on what it does.

A program a `package.json` script runs is a devDependency of the project, never a global install, because a global one runs whatever version the machine has.

For a process's output under muxa, run `muxa logs <process>`.

A script file stays only where no agent is there to run its step: a CI job, a scheduled workflow (Renovate's `postUpgradeTasks` included), a git hook, a Claude Code hook, or a `package.json` lifecycle script (`prepare`) starts it. A step an agent runs in a chat is a line in the nearest README, run with commands that already exist, because a script costs upkeep and breaks on a case it never foresaw.

## Commits and releases

Every commit message and PR title takes a conventional prefix (`feat:`, `fix:`, `chore:`, …), because the prefixes set the release version when `dev` merges into `main`, and a squash merge writes the PR title as the commit on `dev`. A `docs:` commit releases nothing. The release flow is in `RELEASING.md`.

## Checks

In a fresh clone, run `bun install` before the first commit, because the `prepare` script turns the hooks on at install, and a commit before it is checked only in CI.

Never pass `--no-verify`: fix what the hook reports. A hook runs only a check that takes seconds, because it stops every commit or push for that long; the build and the docs site's e2e tests stay in CI. The Claude Code hook that checks a PR title is in `checks/githooks/README.md`. Where each check runs is in `checks/README.md`.
