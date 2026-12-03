# 0011. muxad runs on subscriptions with a cap, not on a timer

**Status:** Accepted

## Context

muxad watches three things: the size of each log file, `muxad.json` (what each start tells it), and, for fail-fast (#47), the exit of each process. Today it reads all of them on a timer, once per second. Each of them has a source that can push a change:

- **Exits:** dekit's runner tells the subscribers on its socket about every task change; its screen and `dekit wait` use this. No CLI command or `dekit.yaml` hook reports the exit of one task: the only hooks are `on_init` and `on_idle`.
- **Log sizes and `muxad.json`:** a file watch (`fs.watch`) on the log folder and on the runner root reports each write. On macOS, 200 appended lines gave 39 events.

ADR 0010 rejected dekit's socket protocol for adding tasks, because it may change before dekit's first release. muxa takes each dekit release through Renovate's weekly PR, and a fix after a dekit update that changes the protocol is the accepted price of that choice. dekit is open source, so the protocol is read from its code.

## Decision

muxad acts on events, not on a timer.

- **Exits:** muxad subscribes to task changes on the runner's socket.
- **Log sizes and `muxad.json`:** muxad watches the log folder and the file.
- **Cap:** each concern runs its check at most once per second, so a process that prints thousands of lines a second does not flood muxad.
- **Missed events:** at each connect and reconnect, the runner sends the full task list before any change, and when a file watch starts, muxad reads every log size once; then it goes on with events. The socket drops when the runner restarts, and a file watch can drop events under load. After an upgrade, the runner keeps the connection and muxad sends `watch` again.

## Consequences

- **Positive:** a change is seen when it happens, not up to a second later, and muxad does no work while nothing changes.
- **Accepted trade-off:** a dekit release that changes the socket protocol breaks the exit subscription until muxa is fixed; the update PR that moves `@dekit/cli` runs muxa's tests on it.
- **Accepted trade-off:** until the log size check and `muxad.json` move to file watches, muxad runs a timer beside the socket subscription.

## Rejected

- One timer for every concern: it is up to a second late, wakes when nothing changed, and never uses the push sources that exist.
- One `dekit wait <task> --for exit` per process: one more program per process, and each process that joins the runner later needs a new wait.
