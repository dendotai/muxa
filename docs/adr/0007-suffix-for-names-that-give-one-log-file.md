---
status: accepted
---

# A suffix separates names that would give one log file

## Context and Problem Statement

A log file is named after the tab name, and different names can give one file: `.web` and `web` both give `web.log`, and on macOS `Web` and `web` do too. For `a b` and `a/b`, dekit's own naming numbers the second file (`a_b-2.log`), so the file of a process changes with the order of the processes.

## Considered Options

- **A suffix that is a hash of the name as typed**
- **A warning with a question at start**: the lines mix after a yes.
- **A number (`.web-2`), `{id}` in the file name**: it follows the order of the processes.
- **A random suffix**: a new file at each start.
- **`_` in place of a dot**: it changes the default tab name `.:build` ([ADR 0005](0005-default-tab-names-from-directory-name.md)).
- **A log file per process in dekit's config**: under `dekit mprocs`, a run with `--config` does not load the user's `mprocs.yaml`. In dekit's own mode muxa does set each log file in dekit's config ([ADR 0010](0010-processes-run-in-dekits-own-mode.md)), and the suffix still keeps the file names apart.

## Decision Outcome

Chosen option: "A suffix that is a hash of the name as typed", because it is the same at each start, and the lines of two processes never mix.

When different names would give one log file, muxa adds a short suffix to the file name of all but one, and starts with no warning: `.web` beside `web` writes `web-oyv.log`. The process list shows each name as typed.

- The name that equals its file name keeps it, in any order; if none or several do, the first one keeps it.
- At a second start, a process that runs keeps its log file, so a new name that would share it gets the suffix, even one that equals its file name.
- `.muxa/logs/processes.json` maps each typed name to its file, so `muxa logs .web` works. It keeps the processes of earlier starts while their files exist, because a file name alone does not tell `a b` from `a/b`.

Two processes with exactly one name still bring up the duplicate-name prompt.

### Consequences

- Good, because the user answers no question.
- Bad, because when no name equals its file name (`a b`, `a/b`), the start order decides which one gets the suffix.
