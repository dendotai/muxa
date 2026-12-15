# 0014. muxad stops a runner whose screen is gone

**Status:** Accepted

## Context

A screen's `muxa` stops the runner on SIGHUP, SIGINT and SIGTERM. A kill it cannot catch (SIGKILL, or the close button of a tab in the Claude desktop app's Terminal panel) ends the screen's `muxa` and its dekit console, but the runner and its processes keep running with no screen (#348). Detach must still leave the processes running (ADR 0010, #88).

- muxad already runs inside the runner and wakes once per second to check log sizes (ADR 0011).
- dekit has no option that stops a runner when its last console goes; `d` closes the console the same way a lost console does, as far as the runner can tell.
- Several screens can show one runner: a second `muxa` in the directory opens one.

## Decision

- **Screen record.** Each screen's `muxa` writes its process id in the runner root before it opens dekit's console, and deletes it when the screen ends with Detach or a quit.
- **Check.** In its once-per-second timer, muxad checks whether each recorded process still runs. A record whose process is gone is deleted. When it deletes one and no record is left, muxad stops the runner with `dekit runner stop`, as the screen's own SIGHUP handler does.
- **Second start.** A screen opened before muxad sees the dead one writes its own record and keeps the runner. A start after the stop starts a new runner.

## Consequences

- **Positive:** a runner whose last screen ended without Detach stops within about 1 second, whatever ended the screen.
- **Positive:** a Detach needs no record of its own; the absence of a screen record is the Detach.
- **Accepted trade-off:** a runner that lost its screen before this check existed runs the muxad of the muxa version that started it, so it keeps running until a `muxa` opens it.
- **Accepted trade-off:** a runner started with no screen (`dekit up` alone, as a test does) has no record, so muxad never stops it.

## Rejected

- A Unix socket that each screen holds open to muxad: the stop comes at once, but muxad gets a server to keep, for a goal that a few seconds meet.
- An option in dekit that stops a runner when its last console goes without `d`: dekit is a third-party program, and the fix would wait for its release.
- A separate Detach record that muxad reads: a second record to keep in step with the screen record, and the case of two screens needs a rule of its own.
