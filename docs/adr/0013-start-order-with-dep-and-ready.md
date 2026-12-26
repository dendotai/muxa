---
status: accepted
---

# `--dep` and `--ready` change the process before them, with two hyphens only

## Context and Problem Statement

A process often needs another one first: a backend needs its database to accept connections. dekit already holds a task back until the tasks in its `deps` are ready, and a task's `ready` holds one check (`dekit help config/tasks`), so muxa needs only a way to say both on the command line. The command grammar is positional ([ADR 0003](0003-positional-command-grammar.md)) and public syntax in users' scripts, so a flag that changes one process needs a place in it that no later flag takes.

## Considered Options

- **`--dep <tab name>` and `--ready <check>` after the process they change, with the check on the process waited on**
- **`--depends-on`**: long for a flag typed per process.
- **One-letter forms (`-a`, `-r`)**: they look like the flags that start a process.
- **`--on`**: reads as "runs on db".
- **`--after`**: says when, not that muxa also starts the process named.
- **`+dep` and `+ready`**: `+` means "off" in `sh` and a tag in dekit, and a tab name could no longer start with `+`.
- **The waiting process holds the check (`--dep db:5432`)**: every process that waits on `db` repeats it.
- **Ready always means "started"**: a database starts before it accepts connections, so its dependents fail on start.
- **dekit's own `tcp` check**: it passes at the first accepted connection, and Docker, with Docker Desktop and on Linux without it, accepts connections on a published port before the container listens, then closes them at once.
- **The stricter `tcp:` check for `-d` and `-i` alone**: a `docker run` or `docker compose up` under `-c` or `-s` has the same early port.

## Decision Outcome

Chosen option: "`--dep <tab name>` and `--ready <check>` after the process they change, with the check on the process waited on", because dekit then starts the processes in order and starts a dependency with its dependent, so muxa holds nothing back itself.

- `--dep <tab name>` and `--ready <check>` come after the parts of `-c`, `-s`, `-w`, `-d`, or `-i`, in any order, and change that process. `--dep` can repeat.
- A flag that changes one process has two hyphens only and gets no one-hyphen form. A one-hyphen flag starts a process or sets something for the whole run.
- The process that others wait on carries the check: `tcp:<port>`, `http://<url>`, `log:<text>`, `cmd:<command>`, or `file:<path>`, written to its task's `ready`. For `tcp:`, dekit runs muxa's own program as a `cmd` check, which passes once a connection stays open for a moment or the server sends data. With none, a process is ready once it starts. A Compose service with none is ready when Docker reports it healthy, if the Compose file gives it a healthcheck, and otherwise once Docker attaches to its container.
- `--dep` names a tab name of the same command. An unknown name, a name two processes share, or processes that wait on each other, stop muxa before anything starts. Basic mode takes neither flag.

### Consequences

- Bad, because `--dep` and `--ready` have no short form, so a command line with many dependencies is long.
- Bad, because a dekit task has one `ready`, so a Compose service with a healthcheck is ready only when healthy for every process that waits on it, even one that Compose would start once the service starts.
- Bad, because a server that closes every connection at once and sends nothing never passes `tcp:`; its process takes another check.
