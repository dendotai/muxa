## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues (`gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical labels, strings equal to their names, plus the state labels the maintenance workflow manages. See `docs/agents/triage-labels.md`.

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

## Comments

A comment earns its place by adding something the code can't say itself: a reason, a constraint, a deliberate difference. Before writing one, check whether it restates the code or names what a type or an identifier already makes clear; if so, the code reads better without it.

## Line breaks

In a file in this repo, write each paragraph, list item, and comment point on one line, whoever writes it, Claude included; the editor soft-wraps, and no tool in this repo rewraps text. Line breaks go between paragraphs, list items, table rows, code blocks, separate comment points, and directive lines (`biome-ignore`, `@ts-expect-error`, JSDoc `@` tags).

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
