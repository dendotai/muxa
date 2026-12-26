# Testing

How muxa's tests are built, and the fixture monorepos they need.

## Running the tests

- The integration tests start the built `packages/muxa/dist/index.js`, not the source, so `packages/muxa/tests/global-setup.ts` runs `bun run build` in `packages/muxa` once before each test run.
- Each test file runs with its own temporary `XDG_STATE_HOME` (`packages/muxa/tests/own-state-dir.ts`), so the muxa processes it starts keep their list of Log directories out of the developer's. A test that needs another one sets it itself. Every temporary directory of a run is in one that the run deletes ([checks/tests/README.md](../../checks/tests/README.md#the-home-and-the-temporary-directory)). The tests also have a home of the run, which dekit writes to, and the run fails when they still wrote to the developer's home.
- The tests run with Vitest on Node, not `bun test`. `bun run test` at the repo root runs every test of `packages/muxa`, the docs app's unit tests in `apps/docs/src` ([apps/docs/README.md](../../apps/docs/README.md) says what each checks), `checks/`, `maintenance/` and `release/` (the projects in `vitest.config.ts`), and fails on code that no test runs ([checks/tests/README.md](../../checks/tests/README.md)); `bun run test` in `packages/muxa` runs muxa's tests alone, with `MUXA_TEST_MODE=1`, and checks no coverage.
- The tests use Node's APIs, never Bun's (`Bun.spawn`, `Bun.sleep`), because Vitest runs them on Node.
- The integration tests start muxa with the Node that runs the tests (`muxaRuntime` in `packages/muxa/tests/helpers/constants.ts`). Coverage counts those muxa processes too: the build writes a source map, and `coverage.autoAttachSubprocess` reads it, so the report shows `src/` files.
  - Each such process writes its coverage file as it exits, and Vitest parses every file once a worker's test files end, so `packages/muxa/tests/wait-for-coverage-files.ts` waits after each integration test file, up to 5 s, until each file there parses. A process that starts its file after that wait can still fail the run.
- `runInTerminal` opens its pseudo-terminal with `node-pty`.
- Imports use `@/` for `packages/muxa/src/` and `@tests/` for `packages/muxa/tests/`.
- A test of a file inside a directory module that `index.ts` does not export sits beside that file (`packages/muxa/src/migrate/convert.test.ts`), because the lint fails an import past `index.ts` from `packages/muxa/tests`. A test that only needs such a function to build its input passes plain values, and a test through the CLI checks the modules together.
- The docs site's components have their unit tests in Chromium (`apps/docs/src/**/*.browser.test.tsx`, the project `docs in Chromium`).
- The root `bun run test` does not run the docs site's HTTP test and browser tests, `bun run e2e` in `apps/docs` ([apps/docs/README.md](../../apps/docs/README.md#the-http-test), [the browser tests](../../apps/docs/README.md#the-browser-tests)).

## Test mode

With `MUXA_TEST_MODE=1`, a start prints the `dekit.yaml` it would write and each `dekit` command it would run, starts no dekit, and writes no file:

```text
Would write /…/.muxa/runners/basic-npm-monorepo/dekit.yaml:
"defaults":
  "env":
    "MUXA_RUNNING": "1"
    "FORCE_COLOR": "1"
"tasks":
  "frontend":
    "label": "frontend"
    "cmd": "npm run dev"
    "cwd": "/…/packages/frontend"
    "autostart": true
    "log":
      "file": "/…/.muxa/logs/frontend.log"
      "mode": "append"
"on_init":
  "command": "batch"
  "commands":
    - "command": "remove"
      "target": "@muxa/muxad"
    - "command": "add"
      "target": "@muxa/muxad"
      "spec":
        "cmd": ["/…/node", "/…/packages/muxa/dist/index.js"]
        "cwd": "/…/.muxa/runners/basic-npm-monorepo"
        "env":
          "MUXA_MUXAD": "1"
Would execute: dekit '-C' '/…/.muxa/runners/basic-npm-monorepo' 'runner' 'start'
Would execute: dekit '-C' '/…/.muxa/runners/basic-npm-monorepo' 'reload' '--yes'
Would execute: dekit '-C' '/…/.muxa/runners/basic-npm-monorepo' 'up'
Would execute: dekit '-C' '/…/.muxa/runners/basic-npm-monorepo'
Would execute: dekit '-C' '/…/.muxa/runners/basic-npm-monorepo' 'runner' 'stop'
```

- `muxa clean` and `muxa migrate` change their files in test mode too; `muxa migrate` prints `Would execute:` with the package manager command that adds muxa to `devDependencies`, in place of running it.
- `commandContext` in `packages/muxa/src/index.ts` is the one reader of `MUXA_TEST_MODE`, and `testModeDekit` in `packages/muxa/src/test-mode.ts` is test mode's `Dekit`. Its console stands for a quit: it prints the console and `runner stop`, ends with code 0, and every read after it answers as a stopped runner does.
- `startConfig` in `packages/muxa/tests/helpers/start-config.ts` calls `runStart` in the test process with `scriptedDekit` and test mode on, and returns the `dekit.yaml` it recorded or the error it stopped on; the command-generation and environment suites use it, so a config change fails with a diff in milliseconds.
  - `startProcesses` returns the processes of that `dekit.yaml`: the name as typed, the command without the `sh -c` around it, the directory, and the log file; `firstTaskCmd` returns the `cmd` of the first task.
  - A test of a name, a command, or a directory reads them here, so a change to how muxa starts dekit changes only the helper.
- `processesOf` in `packages/muxa/tests/helpers/muxa-runner.ts` reads the same processes from the printed `dekit.yaml` of a CLI run, and `dekitConfigOf` or `dekitTasksOf` the tasks themselves (the shell wrapping, the log field, `mouse_scroll_speed`).
- `runMuxa` in `packages/muxa/tests/helpers/muxa-runner.ts` starts muxa in test mode and returns its output.
- `scriptedDekit` in `packages/muxa/tests/helpers/scripted-dekit.ts` is a `Dekit` for unit tests: it records each dekit command and answers from the test, so a test of the Runner module (`packages/muxa/tests/unit/runner.test.ts`), of how `restart`, `stop`, and `start` find a process, or of a start through `runStart` (`packages/muxa/tests/unit/start.test.ts`) needs no dekit binary and no terminal.
- `recordedContext` in `packages/muxa/tests/helpers/command-context.ts` is a command context for unit tests: it answers each question from the test, records each line and question in order, and holds a `scriptedDekit`. The unit tests of `muxa clean`, `muxa migrate`, `muxa logs`, and a start use it (`muxa logs` with a `LogOutput` of its own in place of stdout); their CLI suites keep only the cases that need a real terminal, the real exit, or a real Runner.
- `fakeRunner` in `packages/muxa/tests/helpers/fake-runner.ts` is the runner muxad and `controlAndWait` get in a unit test: its `watch` sends the task changes the test gives, its `stopAndWait` ends as the test's `stopOutcome` says, and it records each command, whether the watch ended, and its stops. The tests of how `restart` and `start` wait for the state (`packages/muxa/tests/unit/process-control.test.ts`) send it each state of the process; `stop` waits through dekit's `stop --wait`, which `packages/muxa/tests/integration/cli/process-control.test.ts` runs. The muxad tests (`packages/muxa/tests/unit/muxad.test.ts`) run `runMuxad` with it under Vitest's fake timers; `packages/muxa/tests/integration/e2e/dekit-kill-others.test.ts` is the one `-k` test with real dekit.
- Test mode still asks a runner that runs in the directory for its tasks (`dekit ls`), and `restart`, `stop`, and `start` act on it, so a test can start a runner with `dekit up` and drive it through `runMuxa`.
- `runInTerminal` in `packages/muxa/tests/helpers/terminal-runner.ts` starts muxa in a pseudo-terminal with `MUXA_TEST_MODE` unset, so muxa starts the real dekit; use it for a test that needs a TTY or a keypress.
  - A runner outlives a muxa that a test kills, so `cleanupFixture` stops each runner whose root is inside the directory it deletes.
  - `packages/muxa/tests/clean-up-after-run.ts` stops the runners that failed tests leave at the end of a run, and `packages/muxa/tests/stop-runners-of-killed-runs.ts`, before a run, the ones that a killed run left.
  - It sets `MUXA_TEST_SKIP_LOGS_LINE_QUESTION=1`, so muxa skips the question about a `muxa logs` line in `CLAUDE.md`; a test of that question passes the variable as `""`.
- `followLogs` in `packages/muxa/tests/helpers/follow-runner.ts` starts `muxa logs … -f` with its output in a pipe. `stopReading` and `readAgain` stop and restart the reading of the pipe while muxa runs, as a pager does; `pause` and `resume` stop muxa itself with `SIGSTOP`.

## Fixture monorepos

Two kinds:

- a directory in `packages/muxa/tests/fixtures/`, for a layout that several tests share
- a temporary directory that the test creates, from `packages/muxa/tests/helpers/fixture-helpers.ts`: `createMonorepoFixture({ type, packages })` writes the workspace config of `type` and, for yarn, pnpm and bun, its lockfile; `cleanupFixture` stops the runners in it and deletes it, in `afterEach`
  - A valid `package.json` or workspace file is written with `createPackageJson`, `createNpmWorkspace`, `createPnpmWorkspace` or `createRootPackageWorkspace`, in a directory from `createTempWorkspace` (or `createTempDir` and `createRootDir`, which `deleteCreatedDirs` deletes in `afterEach`); a file the test is about (a lockfile, a broken `package.json`) and muxa's own state files are written inline.

The directories in `packages/muxa/tests/fixtures/`:

| Directory         | What it covers                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------ |
| `basic-npm`       | npm workspaces with no lockfile; `backend` is both `packages/backend` and `apps/backend`                     |
| `yarn-workspace`  | yarn workspaces with `yarn.lock`                                                                             |
| `pnpm-workspace`  | `pnpm-workspace.yaml` with `pnpm-lock.yaml`                                                                  |
| `bun-workspace`   | workspaces with `bun.lock`                                                                                   |
| `no-workspace`    | a project with `yarn.lock` and no workspaces                                                                 |
| `ambiguous-names` | three packages in `packages/`, `services/` and `tools/`, each in a directory named `backend`                 |
| `scoped-packages` | scoped names (`@company/auth`, `@company/data-layer`, `@company/ui-components`) whose directory names differ |
| `single-dir`      | workspaces listed as plain directories (`api`, `web`, `mobile`), with no glob                                |

## Coverage the tests need

- Each package manager: bun, pnpm, npm, yarn, deno.
- Package manager detection (unit tests in `packages/muxa/tests/unit/package-manager.test.ts`, which assert the Workspace's `namedManager` and the command `packageCommands` gives a script):
  - each lockfile muxa checks (`bun.lock`, `bun.lockb`, `yarn.lock`, `pnpm-lock.yaml`, `package-lock.json`)
  - the `packageManager` field in the root `package.json`, valid and invalid values
  - a lockfile beside a `packageManager` field that names another manager: the lockfile wins
- A detected manager that is not in `PATH`: `packages/muxa/tests/integration/cli/package-manager-fallback.test.ts` sets `PATH` to the runtime's directory only, and muxa falls back to `npm run`.
- The run command of each manager (`npm run`, `yarn run`, `pnpm run`, `bun run`).
  - A test of yarn or pnpm wraps its muxa run in `withFakePackageManager` from `packages/muxa/tests/helpers/fake-package-manager.ts`, so it passes whether or not that manager is installed: the helper puts an empty executable script of that name at the front of the `PATH` it hands the test, and muxa finds it there.
  - A muxa run takes that `PATH` through the `env` option of `runMuxa` or `startProcesses`; a unit test reads the Workspace with `discoverWithFake` or `discoverWithPath` from the same helper, which set `process.env.PATH` and restore it.
- A Compose service (`-d`): a test wraps its muxa run in `withFakeDocker` from `packages/muxa/tests/helpers/fake-docker.ts`, which puts a `docker` script at the front of `PATH` that answers `docker compose config --format json` with the config the test gives, or fails with the text it gives.
- An image (`-i`): test mode starts no process, so `packages/muxa/tests/unit/image.test.ts` runs the script of `imageCommand` with `sh` and a fake `docker` in `PATH` that logs each call and answers `docker image inspect -f` as Docker does.
- A name that matches several packages, a scoped package, and a workspace listed as a plain directory.
- A Deno workspace (`packages/muxa/tests/unit/deno.test.ts`, `packages/muxa/tests/integration/cli/deno-workspace.test.ts`): `createMonorepoFixture({ type: "deno" })` writes a root `deno.json` with `workspace` and a `deno.json` per member, `writeDenoConfig` writes one with comments, and a run wraps in `withFakePackageManager("deno", …)`, since Deno need not be installed.
