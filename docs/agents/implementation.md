# Implementation

How muxa's code is built: its dependencies, its shared utilities, and how it passes commands to dekit.

## Dependencies

muxa's only runtime dependency is `@dekit/cli`. The build bundles every other package into `dist/index.js`, `@den-ai/yeah-no` for the confirmation prompt (ADR 0012), `jsonc-parser` for `deno.json` and `deno.jsonc` (ADR 0001) and for the line of a key in a `package.json`, and `yaml` for `pnpm-workspace.yaml` included. Workspace patterns go through Node's `fs.globSync`, which is why `engines.node` starts at 22.17.0. muxa parses its arguments with no CLI framework (`packages/muxa/src/parser.ts`), because an option such as `-s` takes several arguments by position (ADR 0003). `OPTIONS` in `packages/muxa/src/options.ts` lists each option once: the parser takes its option words from it, `muxa --help` prints its options sections from it, `@den-ai/muxa/parser` exports it, and the docs site's CLI reference builds its option tables from that export (`apps/docs/src/components/options-table.tsx`). A new option gets its row there, and `packages/muxa/tests/unit/options.test.ts` fails on a row with no command line that uses it, and on an option word in `parser.ts` the table lacks. Its details go in `apps/docs/content/docs/reference/cli.mdx`, under a heading whose id is its long name without the dashes (`[#dep]`), which the docs e2e test checks. The docs' command explainer loads `@den-ai/muxa/parser` in the browser, so every module that export reaches has no Node.js import: `packages/muxa/src/image-name.ts`, `list-text.ts` and `wait-order.ts` (the `--dep` check that `processes/index.ts` shares) sit apart for that reason.

After the bundle, the build writes `packages/muxa/LICENSE.md`, the licence file the npm package ships: muxa's licence and the licence of each bundled package, read from `dist/index.js` (`release/write-package-license.mjs`).

On Linux, `muxa logs -f` into a pipe runs `tail --pid` beside it, which tells muxa when the reader closes the pipe (`watchWithTail` in `packages/muxa/src/logs/index.ts`); without it, muxa ends at its next write.

`dekitBinaryPath` in `packages/muxa/src/dekit.ts` finds the binary in the `@dekit/dekit-<os>-<cpu>` package that `@dekit/cli` installs for the machine.

## Shared utilities

- **Line number of `scripts` and `tasks`**: `topLevelKeyLine` in `packages/muxa/src/json-key-line.ts` finds the line of a top-level key in the parsed file: `readPackageScripts` in `packages/muxa/src/workspace.ts` asks it for the `"scripts"` key of a `package.json`, and `readDenoConfig` for the `"tasks"` key of a `deno.json` or `deno.jsonc`. `fileAtLine` puts it after the full path in the error for a missing script (`validateScript`) or task (`validateDenoTask`), as `/path/to/packages/backend/package.json:8`, so an editor's terminal opens the file at that line.
- **Confirmation prompt**: `confirm` from `@den-ai/yeah-no` asks every yes-or-no question (ADR 0012); its README holds the keys and texts.
  - Each call passes `default`, `false` unless a yes is the safe answer, so <kbd>Enter</kbd> always answers. A line that explains the question is printed before the call, because a wrong key prints the question again.
  - `runStart` in `packages/muxa/src/start.ts` calls it when `duplicateNames` in `packages/muxa/src/processes/names.ts` finds two processes with one name, when a process of the same name runs a different command in the runner, and when muxa cannot write the log files, `offerLogsLine` in `packages/muxa/src/logs/line.ts` for the `muxa logs` line in `CLAUDE.md`, `runClean` in `packages/muxa/src/clean.ts` before it deletes log files, and `runMigrate` in `packages/muxa/src/migrate/index.ts` before it tries, replaces, saves a copy, or adds muxa to `devDependencies`.
  - Each command takes it as the `ask` of its command context, beside the output it prints through (Command context below), so a unit test answers its questions and reads its lines in order.

## Directory modules

`packages/muxa/src` is grouped by concern: a concern of several files is a directory module (`log-dir/`, `logs/`, `migrate/`, `muxad/`, `processes/`, `runner/`), and a concern that fits in one file stays a file. A directory module has one interface, its `index.ts`. Outside the directory, a file imports only the directory (`./processes`, `@/processes`), never a file inside it: the `noRestrictedImports` patterns in `biome.json` fail `./*/**`, `../*/**` and `@/*/**` in `packages/muxa`, a path of any depth inside a directory. An import two levels up (`../../x`) fails too, so a file two directories deep imports a top-level file as `@/x`.

Biome's `noImportCycles` fails an import cycle; a type-only import does not count. A cycle is fixed in this order:

- A function that sits in the wrong concern moves to the module whose job it does.
- A function in the right module that a lower-level module needs is passed in by the caller that imports both: `runStart` gives the Runner `logFileOf` from `openStartLogFiles` in the Log directory module, so the Runner does not import that module.
- A function that belongs to two concerns splits its module along them.

## Command context

`CommandContext` in `packages/muxa/src/command-context.ts` holds what a command reads from outside muxa: the directory, the question function, the output, whether stdin is a terminal, the `Dekit`, and test mode. `commandContext` in `packages/muxa/src/index.ts` builds it once and is the one reader of `MUXA_TEST_MODE`; `runClean`, `runMigrate`, `controlProcess` and `printLog` take it, `StartContext` extends it with what only a start reads, and `LogsContext` extends it with `stdout`, the real output stream from `stdoutLogOutput`, so `muxa logs` exits on a closed pipe. In test mode the entry point gives `testModeDekit` to the start alone; `restart`, `stop`, and `start` keep the real dekit, so they act on a runner a test started. Each returns muxa's exit code, and only the entry point ends the process. `muxa workspaces` takes none.

## Workspace

`packages/muxa/src/workspace.ts` answers how the directory muxa runs in runs a script. `discoverWorkspaces` reads its Packages and its managers once:

- `namedManager`: the manager a lockfile, a Deno config, or the `packageManager` field names, in that order, even when it is not in PATH, or none. It picks whether `pnpm-workspace.yaml` lists the Packages, and `rootScripts` gives it to `runMigrate` for the run command it writes, npm when there is none.
- `scriptManager`: the manager that runs each script, npm when none is named or the named one is not in PATH, with `fallbackWarning` for the second case, which `startWarning` gives `runStart` when the command runs scripts. Deno never falls back, because npm cannot run a `deno.json` task.

`packageCommands` gives `planProcesses` the command and the Package directory of each `-s` and `-w` command: the script's run command (`pnpm run dev`, `deno task dev`), or the `-w` command as typed. Before any command, it throws the Deno-missing error when one runs a script, then the error for a missing workspace config when one needs it; then, for each command in turn, the error for an unknown Package and for a missing script or task. `planProcesses` calls it before docker runs for a Compose service. The Deno config reader stays in `packages/muxa/src/deno-config.ts`, because the Settings and directory layout modules read it too.

## Directory layout

`dirLayout` in `packages/muxa/src/dir-layout.ts` is the one place that decides whether a project owns a directory (it has a `package.json`, `deno.json`, or `deno.jsonc`) and where muxa keeps that directory's files: the Log directory, the runners directory, and `.muxa/`. Each command (a start, `muxa logs`, a Verb) builds the layout once and passes it down, so `readSettings`, `resolveLogLimits`, the Runner and `offerLogsLine` never decide again. `ensureMuxaDir` makes `.muxa/` with its `.gitignore` before each write into it, and does nothing for a directory with no project. The module also keeps the log directory list that `muxa clean` reads, `log-directories` in muxa's state directory, and finds the runners directory of a listed Log directory.

muxa has one user, so a change to the name or shape of a stored file ships with no upgrade code: the user moves the old file by hand once the installed muxa has the change.

A directory with no project keeps its files under a name made of its full path, with each `/`, `\`, `:`, `{` and `}` turned into `_` and the first `_` dropped, then `-` and the first 8 characters of the path's SHA-256 hash, because two paths can give one name without it (`/tmp/a:b` and `/tmp/a/b`), and a long name keeps only its last bytes.

## Log directory

`packages/muxa/src/log-dir/index.ts` is the one entry to the files of a Log directory, and only it builds their names from a task path (`<task path>.log`, its `.log.1`, and the `.log.1.tmp` copy of a Rotation), the listing of them, `processes.json`, and the start line:

- `openStartLogFiles` opens the log files of a start: `startRun` writes the start lines and `processes.json`, and the Log directory joins the log directory list. It gives the Runner `logFileOf` and muxad what it keeps under the size limits, or, after a warning, no log files; in test mode it writes nothing.
- `logLimitsCheck` builds the check that muxad runs: the Rotation and the size limits.
- `findLogFile` finds the log file of a name for `muxa logs`, from `processes.json` and, for a log file it does not list, from the names `possibleTaskPaths` gives.
- `readCurrentRun` gives the bytes since the last start line, and with `follow` the bytes after them across Rotations; the logs command (`packages/muxa/src/logs/index.ts`) makes the terminal text from them.
- `logFilesToClean` gives `muxa clean` the files of one Log directory, from whether its processes run, which `runClean` asks the Runner.

The module never imports the Runner. Its tests (`packages/muxa/tests/unit/log-dir.test.ts`) write as dekit does, through a file kept open in append mode.

## Runner root and tasks

The Runner module, `packages/muxa/src/runner/index.ts`, makes every dekit call: no other module builds a dekit command line or reads dekit's JSON. `openRunner` gives the runner of a directory under a title, `dirRunners` and `runnersIn` the runners of every title, and `runnerAt` the runner of one root. A runner reaches dekit through a `Dekit`: `realDekit` runs the binary, `testModeDekit` in `packages/muxa/src/test-mode.ts` prints each command that changes something (test mode), and unit tests pass `scriptedDekit` from `packages/muxa/tests/helpers/scripted-dekit.ts`.

At each start, `start` writes `dekit.yaml` in the runner root and runs `dekit -C <root> up` and `reload --yes`; `attach` opens the console, and after the screen closes it asks the runner for its tasks (ADR 0010). A runner that a quit choice stops takes no new client, so `dekit ls` fails once it is gone; one that answers was left by Detach, and `attach` returns the processes that keep running, for `runStart` in `packages/muxa/src/start.ts` to name. A process keeps running while `dekit ls --json` gives it `live: true`: it runs, waits on its dependencies, or restarts. On a signal, muxa runs `runner stop` and lets the screen close by itself, because `dekit attach` resets the terminal when its runner stops but not on `SIGTERM`.

- **Root**: `openRunner` puts the root in `.muxa/runners/<title>/`, where `<title>` is the process list title with each character a directory name cannot hold turned into `_` (`@acme/web` becomes `@acme_web`). A directory with no `package.json`, `deno.json`, or `deno.jsonc` has its root at `~/.local/state/muxa/runners/<directory path>/<title>/`, with the directory path written as in its Log directory (Directory layout above).
- **Old title**: before muxad's first check and the start, `stopOtherTitles` stops a runner that runs in another root beside this one, since a change of the title moves the root and the old runner's processes write the same log files.
- **Second start**: `plan` reads the runner's tasks once, from `dekit ls --json`, names the start's processes beside the running ones with the function it gets, and gives the start one plan: whether the runner holds tasks, the changed processes, the task paths that start, and the ones that ended before this start (for `-k`). It sorts each process against those tasks: the same command runs on, or starts again when it is not `live`; a new name starts; another command, directory, `--ready` check, or set of `--dep` task paths is a change, which `runStart` restarts after a yes. A Compose service with no `--ready` keeps running when muxa adds or drops its own check (ADR 0013), because dekit keeps a ready task ready; a check typed before still counts. Its `processes` reads `dekit ls` at each call. `start` writes every task of the runner into `dekit.yaml`, so a reload keeps one that stopped. muxa then runs `reload --yes`, `start` for each new task, and `restart` for each replaced one, in place of `up`, which would start again a process that ended. Only a process that starts gets a start line.
- **Processes**: `planProcesses` in `packages/muxa/src/processes/index.ts` returns one `Process` record per process, built once: its command, directory, tab name, task path, `deps`, ready check, a Compose service's own check when no `--ready` is typed, and whether it is a job or an added dependency. It asks nothing, so `runStart` asks the duplicate-name question. `nameProcesses` in `packages/muxa/src/processes/names.ts` gives each process its tab name and task path, with the log files of the running processes taken (ADR 0007), and `findProcess` there finds a process by a name typed later, for `muxa logs`, `restart`, `stop` and `start`.
- **Tasks**: `buildDekitConfig` maps each `Process` to one task, with `autostart: true` so `up` starts it. Its path names its log file, its `label` the name as typed, its `cwd` the package directory of `-s` and `-w` or the current directory, and its `log` the full path of the log file in `append` mode. `defaults.env` sets `MUXA_RUNNING`, and `FORCE_COLOR` when it is not set; `defaults.mouse_scroll_speed` comes from `mouseScrollSpeed`.
- **muxad**: at each start, `buildDekitConfig` adds an `on_init` hook that removes and adds the task `@muxa/muxad`, since a config task path cannot hold `@` and `dekit down` keeps an added task. The task runs muxa's own program with `MUXA_MUXAD=1` in the runner root; `runMuxad` in the muxad module (Muxad files below) then checks the log sizes once per second from the `muxad.json` that each start writes there, which keeps the earlier starts' log files while the runner runs, since a start passes only the log files of the processes it starts, and keeps the last failed check in `log-limits-error.txt` for the warning after the runner stops. The start checks once itself before the Runner starts its processes, when a rotation loses no line.
- **Kill others**: with `-k`, the start writes `kill-others.json` in the runner root, which lists the tasks that had already ended; without it, the start deletes the file. muxad watches the exits through the Runner it gets: the runner's `watch` (`watchRunnerTasks` in `packages/muxa/src/runner/events.ts`, which only the Runner module imports) sends `watch` on the socket that `dekit runner status --json` names and gets every task at each connect, then each change (ADR 0011); a `bye` it cannot follow goes to `kill-others-error.txt`, which the screen's muxa prints as a warning. At most once per second, muxad checks for a process that exited by itself (`exited`), writes it to `kill-others-ended.json`, and runs `runner stop` in a process group of its own, because the stop ends muxad's group. The screen's muxa then prints the process and exits with its code.
- **Muxad files**: `packages/muxa/src/muxad/index.ts` is the one entry to the files in the runner root that carry messages between the screen's muxa and muxad (`muxad.json`, `log-limits-error.txt`, and the three `kill-others` files), and only the module names them. On the screen side, `runStart` calls `startMuxad` right before the Runner starts the processes, and skips it in test mode: it makes the runner root, writes `kill-others.json` and `muxad.json`, removes what muxad reported for an earlier start, and runs the first log-limits check, which `logLimitsCheck` of the Log directory module builds. Once the screen closes, `reports()` on the handle it returns gives the ended process, the watch error, and a limits error only when the start has log files; the start makes the message for an ended process. On muxad's side, `runMuxad` takes the Runner as an argument.
- **Compose services**: `planProcesses` reads the services of the directory's Compose file from `docker compose config --format json` (`readComposeServices` in `packages/muxa/src/compose.ts`), and `composeProcesses` adds each `depends_on` service that no `-d` names, after the other processes. It gives a dependent `deps` on the task path of each service it needs, and a service that another process waits on gets the `ready` of `composeProcesses`: `docker compose ps` reports it healthy when the Compose file gives it a healthcheck, otherwise the log line `Attaching to <container>`, because the dependent's `up --no-deps` neither starts the dependency nor waits for it. A dependency with `condition: service_completed_successfully` is a dekit job, which its dependents wait to end. `planProcesses` marks such a process as added; the Runner ends its label with a space and `*` and gives its task the tag `added-dependency`, so it gives the plain name to `muxa stop` and `muxa restart`. A second start keeps every key of their spec.
- **Images**: `-i` gives a process whose `cmd` is the shell script of `imageCommand` in `packages/muxa/src/image.ts`. The script pulls a missing image, then reads its `EXPOSE` ports and data directories with `docker image inspect`, one per line, because a missing image has none to read when muxa starts, and the pull shows in the tab. It then `exec`s `docker run --rm --init`. `volumePrefix` names the volumes from the directory muxa runs in, the tab name, and the image's tag or digest, so two tags of one image never share a volume.
- **Start order**: `planProcesses` turns the tab names of `--dep` and the services of a Compose service into task paths for `deps`, and stops on an unknown name, a name two processes share, or a loop, before the duplicate-name question. A `--ready` check is the process's ready check, ahead of a Compose service's own (ADR 0013).
- **YAML**: `toYaml` writes each key and string as a JSON string, which YAML reads as a double-quoted scalar, so `dekit.yaml` needs no YAML writer.

## Shell wrapping

dekit runs a task's `cmd` without a shell, and refuses a string `cmd` with a shell's syntax in it. `packages/muxa/src/shell.ts` owns a command's dekit form: `dekitCommand` gives `["sh", "-c", "<command>"]` when `needsShellWrapping` finds a shell's syntax, and otherwise the string form, which dekit splits into words. `typedCommand` gives back the command as typed, and `sameDekitCommand` compares two forms as dekit runs them, for a second start; `shellWords` splits a string as dekit does, so a second start compares a command or a `cmd:` ready check with the words `dekit ls` gives back, and `quotedWord` quotes a word for the replace question; `mprocsModeTabName` gives the tab name a command had when muxa ran `dekit mprocs` with `--names` (ADR 0002), for a log file of that time. Only the Runner builds the dekit form, from a `Process`'s `command` and the command of its `cmd:` ready check.

A command is wrapped when `needsShellWrapping` finds any of:

- an operator or redirection: `&`, `|`, `;`, `<`, `>`
- a glob: `*`, `?`, `[`, `]`
- text in braces: `{a,b}`, `{x}`
- a `$`: `$VAR`, `${VAR}`, `$$`
- command substitution or a subshell: `` `cmd` ``, `$(cmd)`, `(cmd)`
- a `~` at the start of a word or after `:`
- a backslash
- a quote, `'` or `"`
- a variable set before the command: `NODE_ENV=production npm start`
- a `#` at the start of a word, or a line break
- a shell keyword (`if`, `!`, `for`) or a builtin (`cd`, `exit`, `export`) as the first word

The rules are the same for `-c`, basic mode, `-s`, `-w`, and a `--ready cmd:` check: `muxa -s backend dev` with `yarn.lock` runs `yarn run dev` with `cwd` set to the package directory, and `muxa -c 'npm test'` runs `npm test`.

`muxa migrate` splits a script into words and operators with its own reader, `tokenize` in `packages/muxa/src/migrate/convert.ts`, because it converts a script and never runs it.
