---
status: accepted
---

# Processes run in dekit's own mode, from a dekit.yaml that muxa writes

## Context and Problem Statement

[ADR 0002](0002-dekit-in-mprocs-mode-with-muxa-owned-logs.md) ran `dekit mprocs`, because dekit's own mode had no logs. dekit's own mode now has `dekit logs`, `restart`, `stop`, and `start`, which muxa would otherwise build over `--server` and `--ctl`. Users still type only `muxa` commands.

dekit's own mode has limits that shape the design:

- `dekit logs` keeps the last 10,000 lines of each task in memory and loses them when the runner stops, so `muxa logs` after a quit needs a file.
- Only a task's config (`dekit.yaml`, or the socket protocol, which "may still change before the first release") gives a task a `log:` file. `dekit spawn` cannot.
- dekit has one runner per root directory. The console names the runner after that directory. Key bindings and the list title live only in the user's own dekit config.
- A task path takes letters, digits, `.`, `_`, `-`, and `/` only; a task's `label` shows any text.
- In `append` mode dekit opens the log file with `O_APPEND`, so emptying it while dekit writes is safe.

## Considered Options

- **dekit's own mode, from a `dekit.yaml` that muxa writes, with one runner per directory**
- **`dekit mprocs`, as in ADR 0002**: muxa would build `restart`, `stop`, and `start` itself, because dekit's own commands do not see its processes.
- **`dekit spawn` with logs only in `dekit logs`**: no output after a quit, and at most 10,000 lines per process.
- **Tasks added through dekit's socket protocol**: it may change before dekit's first release.
- **One runner per run**: two `web` processes at once make `muxa restart web` fail again.
- **Every quit stopping every process**: `d` says "leave everything running".
- **Key bindings written into the user's dekit config**: they apply to every dekit project of that user.
- **Rotation only while a muxa command runs**: a run left after `d` grows past its limit.
- **A muxa server**: a second control route next to dekit's socket.

## Decision Outcome

Chosen option: "dekit's own mode, from a `dekit.yaml` that muxa writes, with one runner per directory", because dekit already has the logs and the commands that muxa would otherwise build, and a process never has two copies in one directory.

At each start, muxa writes `.muxa/runners/<title>/dekit.yaml`, then runs `dekit -C .muxa/runners/<title> runner start`, `reload --yes`, and `up`, and attaches. When the runner already runs, `start` or `restart` for each process that starts takes the place of `runner start` and `up`, which would start again a process that ended. `<title>` is the process list title, with characters a directory name cannot hold turned into `_`. A directory with no `package.json`, `deno.json`, or `deno.jsonc` keeps its root under `~/.local/state/muxa/runners/`.

- **Processes.** One task per process, its path the log file's name without `.log`, its `label` the tab name as typed. A command muxa wraps runs as `sh -c`, any other as dekit's string form.
- **Logs.** Each task writes `.muxa/logs/<process>.log` in append mode. Start lines and rotation stay muxa's.
- **muxad.** A hidden task, `@muxa/muxad`, runs muxa's own program and does rotation and the total size limit. It stops with the runner, so rotation lasts as long as the processes.
- **Quit.** Each choice of dekit's quit menu does what it says: `x` and `s` stop every process, and `d` leaves them running. The next `muxa` in the directory opens the screen on them.
- **One runner per directory.** A start with the processes that already run opens the screen. New names join the runner. A name that runs a different command asks before it replaces it, default No. An open run is a runner that runs.
- **Verbs.** `muxa restart`, `stop`, and `start` call dekit's commands of the same name. muxa uses no `--server`, no `--ctl`, and no TCP port.

### Consequences

- Good, because the verbs never meet a duplicate name from a second run, and there are no `run-<id>.json` records.
- Good, because the screen shows names as typed; the suffix of [ADR 0007](0007-suffix-for-names-that-give-one-log-file.md) is only in file names.
- Bad, because a quit choice that stops processes, from any screen in the directory, stops all of them.
- Bad, because a change of the title moves the root, so muxa stops the runner under the old title.
- Bad, because muxad is one more Node process per runner.
