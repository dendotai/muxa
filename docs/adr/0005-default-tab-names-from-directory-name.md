---
status: accepted
---

# Default tab names come from the package's directory name

## Context and Problem Statement

A process with no name in the command gets one from muxa. The tab name shows in dekit's process list, which is narrow. The package name in `package.json` is the unique one, but in a monorepo it is often scoped (`@myapp/backend`), so a tab name built from it is long and every tab starts with the same scope.

## Considered Options

- **The package's directory name**
- **The package name from `package.json`**: unique, but long and repeated in scoped monorepos.
- **The identifier as typed in the command**: one package would get a different tab name for each way of naming it.

## Decision Outcome

Chosen option: "The package's directory name", because it gives short tabs with no repeated scope, and the same tab name for every way of naming one package.

When the command gives no name:

- `-c` and basic mode: the command itself (`npm run dev`), commas included. Only the name of its log file is cut, at 200 characters.
- `-s`: the package's directory name, a colon, and the script (`backend:dev`); the root is `.` (`.:build`)
- `-w`: the package's directory name alone (`mobile`)

Below the root, the directory name is used however the package was named in the command: `-s @myapp/backend dev` and `-s ./packages/backend dev` both give `backend:dev`.

### Consequences

- Bad, because two packages in directories of one name (`packages/backend`, `tools/backend`) get the same default name, which brings up the duplicate-name prompt; the user names one of them.
