# 0011. muxad watches exits on the runner's socket, and log sizes on a timer

**Status:** Accepted

## Context

muxad watches three things: the size of each log file, `muxad.json` (what each start tells it), and, for fail-fast (#47), the exit of each process. Each of them has a source that can push a change:

- **Exits:** dekit's runner tells the subscribers on its socket about every task change; its screen and `dekit wait` use this. No CLI command or `dekit.yaml` hook reports the exit of one task: the only hooks are `on_init` and `on_idle`.
- **Log sizes and `muxad.json`:** a file watch (`fs.watch`) on the log directory and on the runner root reports each write. On macOS, 200 appended lines gave 39 events.

ADR 0010 rejected dekit's socket protocol for adding tasks, because it may change before dekit's first release. muxa takes each dekit release through Renovate's weekly PR, and a fix after a dekit update that changes the protocol is the accepted price of that choice. dekit is open source, so the protocol is read from its code.

## Decision

- **Exits:** muxad subscribes to task changes on the runner's socket.
- **Log sizes and `muxad.json`:** muxad reads `muxad.json` and checks every log size on a timer, once per second.
- **Cap:** muxad checks for an ended process at most once per second, so a burst of task changes does not flood muxad.
- **Missed events:** at each connect and reconnect, the runner sends the full task list before any change; then muxad goes on with events. The socket drops when the runner restarts. After an upgrade, the runner keeps the connection and muxad sends `watch` again.

## Consequences

- **Positive:** an exit is seen when it happens, not up to a second later.
- **Accepted trade-off:** a dekit release that changes the socket protocol breaks the exit subscription until muxa is fixed; the update PR that moves `@dekit/cli` runs muxa's tests on it.
- **Accepted trade-off:** muxad wakes once per second while nothing changes, to read one file and list the log directories.

## Rejected

- One timer for every concern: an exit is seen up to a second late, and the socket that pushes exits goes unused.
- One `dekit wait <task> --for exit` per process: one more program per process, and each process that joins the runner later needs a new wait.
- File watches for log sizes and `muxad.json` (#110): a check capped at once per second lets a fast writer pass its limit by up to a second of output, the same as the timer. With logs in the home directory, the total limit covers every project's directory under the home log directory, so muxad would watch that whole tree, follow new project directories, and survive `muxa clean` deleting them. A start deletes and writes the runner root again, which ends a watch on `muxad.json`. The gain is muxad's idle time: one file read and one directory listing per second.
