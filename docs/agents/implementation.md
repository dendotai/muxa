# Implementation

How muxa's code is built: its dependencies, its shared utilities, and how it passes commands to dekit.

## Dependencies

muxa's only runtime dependencies are the dekit canary packages. The build bundles every other package into `dist/index.js`, `@den-ai/yeah-no` for the confirmation prompt included (ADR 0012). muxa parses its arguments with no CLI framework (`packages/muxa/src/parser.ts`).

The dekit canary packages, `@den-ai/dekit-canary-<os>-<cpu>`, are `optionalDependencies` at one exact version, and `dekitBinaryPath` in `packages/muxa/src/dekit.ts` finds the binary in the one npm installed (ADR 0009). `.github/workflows/update-dekit-canary.yml` publishes a newer canary and opens the PR that moves the pin; `packages/muxa/scripts/update-dekit-canary.ts` holds its steps, one command each.

## Shared utilities

- **Line number of `scripts`**: `readPackageScripts` in `packages/muxa/src/package-manager.ts` finds the line of the `"scripts"` key in a `package.json`. `validateScript` puts it after the full path in the error for a missing script, as `/path/to/packages/backend/package.json:8`, so an editor's terminal opens the file at that line.
- **Confirmation prompt**: `confirm` from `@den-ai/yeah-no` asks every yes-or-no question (ADR 0012); its README holds the keys and texts.
  - Each call passes `default`, `false` unless a yes is the safe answer, so <kbd>Enter</kbd> always answers. A line that explains the question is printed before the call, because a wrong key prints the question again.
  - `checkDuplicateNames` calls it when two processes have one name, `joinRunner` in `packages/muxa/src/second-start.ts` when a process of the same name runs a different command in the runner, `packages/muxa/src/index.ts` when muxa cannot write the log files, `offerLogsLine` in `packages/muxa/src/logs-line.ts` for the `muxa logs` line in `CLAUDE.md`, `runClean` in `packages/muxa/src/clean.ts` before it deletes log files, and `runMigrate` in `packages/muxa/src/migrate.ts` before it tries, replaces, saves a copy, or adds muxa to `devDependencies`.

## Runner root and tasks

At each start, `packages/muxa/src/index.ts` writes `dekit.yaml` in the runner root and runs `dekit -C <root> up`, `reload --yes`, and `attach`; after the screen closes, it asks the runner for its tasks (ADR 0010). A runner that a quit choice stops takes no new client, so `dekit ls` fails once it is gone; one that answers was left by Detach, and muxa names its processes. After a signal, muxa runs `runner stop` when the runner still runs.

- **No terminal**: when stdin or stdout is not a TTY, `runWithNoTerminal` in `packages/muxa/src/no-terminal.ts` runs in place of `attach`. It prints the log files with `printOutputs` in `packages/muxa/src/logs.ts`, the reader of `muxa logs -f`, and watches the tasks with `watchRunnerTasks`; once every process has ended it runs `runner stop`, then reads the log files to their end. With `-k`, muxad stops the runner, as with the screen.
- **Root**: `runnerRoot` in `packages/muxa/src/runner.ts` returns `.muxa/<title>/`, where `<title>` is the process list title with each character a folder name cannot hold turned into `_` (`@acme/web` becomes `@acme_web`). A folder with no `package.json` has its root at `~/.local/state/muxa/runners/<folder path>/<title>/`; `homeFolderName` in `packages/muxa/src/log-files.ts` writes the folder path the same way for the runners and for the home log folder.
- **Old title**: before the start, muxa stops a runner that runs in another root beside this one (`otherRoots`), since a change of the title moves the root.
- **Second start**: when the runner runs, `runnerTasks` reads its tasks from `dekit ls --json`, and `joinRunner` sorts each process: the same command runs on, a new name starts, and another command restarts after a yes. `mergeTasks` writes every task of the runner into `dekit.yaml`, so a reload keeps one that stopped. muxa then runs `reload --yes`, `start` for each new task, and `restart` for each replaced one, in place of `up`, which would start again a process that ended. Only a process that starts gets a start line.
- **Tasks**: `buildDekitConfig` writes one task per process. Its path is the log file's name without `.log`, its `label` the name as typed, its `cwd` the package folder of `-s` and `-w` or the current folder, and its `log` the full path of the log file in `append` mode. `defaults.env` sets `MUXA_RUNNING`, and `FORCE_COLOR` when it is not set; `defaults.mouse_scroll_speed` comes from `mouseScrollSpeed`.
- **muxad**: at each start, `buildDekitConfig` adds an `on_init` hook that removes and adds the task `@muxa/muxad`, since a config task path cannot hold `@` and `dekit down` keeps an added task. The task runs muxa's own program with `MUXA_MUXAD=1` in the runner root; `runMuxad` in `packages/muxa/src/muxad.ts` then checks the log sizes once per second from the `muxad.json` that each start writes there, which keeps the earlier starts' log files while the runner runs, since a start passes only the log files of the processes it starts, and keeps the last failed check in `log-limits-error.txt` for the warning after the runner stops. The start checks once itself before dekit starts its tasks, when a rotation loses no line.
- **Kill others**: with `-k`, the start writes `kill-others.json` in the runner root, which lists the tasks that had already ended; without it, the start deletes the file. `watchExits` in `packages/muxa/src/kill-others.ts` runs in muxad: `watchRunnerTasks` in `packages/muxa/src/runner-events.ts` sends `watch` on the socket that `dekit runner status --json` names and gets every task at each connect, then each change (ADR 0011); a `bye` it cannot follow goes to `kill-others-error.txt`, which the screen's muxa prints as a warning. At most once per second, muxad checks for a task that shows `exited`, writes it to `kill-others-ended.json`, and runs `runner stop` in a process group of its own, because the stop ends muxad's group. The screen's muxa then prints the process and exits with its code.
- **Compose services**: `buildCommands` reads the services of the folder's Compose file from `docker compose config --format json` (`readComposeServices` in `packages/muxa/src/compose.ts`), and `composeProcesses` adds each `depends_on` service that no `-d` names, after the other processes. `startOrder` gives a dependent `deps` on the task path of each service it needs, and a service that another process waits on gets the `ready` of `composeProcesses`: `docker compose ps` reports it healthy when the Compose file gives it a healthcheck, otherwise the log line `Attaching to <container>`, because two `up` that both start one container clash on its name. A dependency with `condition: service_completed_successfully` is a dekit job, which its dependents wait to end. An added dependency's label ends with ` *` and its task has the tag `added-dependency`, so `taskName` gives the plain name to `muxa stop` and `muxa restart`. `mergeTasks` keeps `deps`, `ready`, `tags`, and `type`.
- **Start order**: `startOrder` in `packages/muxa/src/start-order.ts` turns the tab names of `--dep` and the services of a Compose service into task paths for `deps`, and stops on an unknown name or a loop; `packages/muxa/src/index.ts` calls it before the duplicate-name question. `buildDekitConfig` writes a `--ready` check as the task's `ready`, ahead of a Compose service's own (ADR 0013).
- **YAML**: `toYaml` writes each key and string as a JSON string, which YAML reads as a double-quoted scalar, so muxa needs no YAML package.

## Shell wrapping

dekit runs a task's `cmd` without a shell, and refuses a string `cmd` with a shell's syntax in it. `needsShellWrapping` in `packages/muxa/src/command-builder.ts` decides whether a command runs as `["sh", "-c", "<command>"]`; any other command is dekit's string form, which dekit splits into words.

A command is wrapped when `needsShellWrapping` finds any of:

- an operator or redirection: `&`, `|`, `;`, `<`, `>`
- a glob: `*`, `?`, `[`, `]`
- text in braces: `{a,b}`, `{x}`
- a variable: `$VAR`, `${VAR}`
- command substitution or a subshell: `` `cmd` ``, `$(cmd)`, `(cmd)`
- a `~` at the start of a word or after `:`
- a backslash
- a quote, `'` or `"`
- a variable set before the command: `NODE_ENV=production npm start`
- a `#` at the start of a word, or a line break
- a shell keyword (`if`, `!`, `for`) or a builtin (`cd`, `exit`, `export`) as the first word

The rules are the same for `-c`, basic mode, `-s`, and `-w`: `muxa -s backend dev` with `yarn.lock` runs `yarn run dev` with `cwd` set to the package folder, and `muxa -c 'npm test'` runs `npm test`.

`muxa migrate` splits a script into words and operators with its own reader, `tokenize` in `packages/muxa/src/migrate-scripts.ts`, because it converts a script and never runs it.
