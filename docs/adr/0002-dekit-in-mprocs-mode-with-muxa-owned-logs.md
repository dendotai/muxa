---
status: superseded by ADR-0010
---

# Processes run on dekit in mprocs mode, and muxa owns their log files

## Context and Problem Statement

Agents need every process's full output and a way to restart a process (#5). mprocs was renamed to dekit after 0.9.6, so muxa needs a new program under its screen, and a rule for who keeps the log files.

[ADR 0010](0010-processes-run-in-dekits-own-mode.md) replaces the mode, and with it `--server`, `--ctl`, and the `run-<id>.json` records. The start line, the rotation, and which file is freed first still hold, and this ADR is where they are recorded.

## Considered Options

- **`dekit mprocs`, with muxa owning the log lifecycle**
- **mprocs 0.9.6 with `--log-dir`**: it works with muxa's flags, but it is the last `mprocs` release.
- **muxa's own runner**: it would have to replace terminal drawing, input, scrolling, and interactive programs.
- **dekit's own mode**: it had no logs.
- **dekit's `--log-mode truncate`**: it clears the file at each start, so a crash before a muxa restart is lost, and it does not open files with `O_APPEND`, so muxa cannot rotate safely.

## Decision Outcome

Chosen option: "`dekit mprocs`, with muxa owning the log lifecycle", because it takes muxa's current flags and gets new releases, which mprocs does not.

muxa runs `dekit mprocs` with its current flags, at least at first, and talks to the session through `--server` and `--ctl`. Users type only `muxa` commands: muxa wraps each dekit action it needs, and dekit stays a part users do not see, as mprocs was. dekit's own process commands (`dekit restart`) do not see a `dekit mprocs` session.

dekit writes one log file per process with `--log-mode append`, and muxa owns the lifecycle:

- **Start line.** A `muxa started` line at each start, which clears no earlier output.
- **Rotation.** muxa copies `web.log` to `web.log.1` and then empties `web.log`. Emptying is safe while dekit writes, because append mode opens files with `O_APPEND`.
- **Total size.** At the limit on the total size, muxa deletes `.log.1` files, with a `.log.1.tmp` copy that a killed muxa left, and only empties `.log` files: a dekit whose muxa was killed can hold one open, and what it writes into a deleted file is lost.
- **Run records.** Each run keeps a `run-<id>.json` in its log directory, written at each check, so the logs of an open run go after the logs of ended ones, and one of two runs with one log file rotates it.

### Consequences

- Bad, because dekit cannot reopen its log files, so a line written in the last moments of a rotation can be lost, as with logrotate's `copytruncate`.
- `restart`, `stop`, and `start` select a process by position before they act, so the process stays selected in the screen; dekit has no command that reports the selection.
- Quit is `q` then `x`, and muxa exits 0 even after a process failed.
