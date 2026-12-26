---
status: accepted
---

# The lockfile picks the package manager for `-s`, before the `packageManager` field

## Context and Problem Statement

`-s backend dev` runs a `package.json` script, so muxa must pick `npm`, `yarn`, `pnpm`, or `bun` to run it. A project shows its package manager in two places: the lockfile at the root, and the `packageManager` field in the root `package.json` that Corepack reads. The field looks like the authoritative source, but many projects have no field, and a field can stay behind after a team moves to another manager.

## Considered Options

- **The lockfile first**
- **The `packageManager` field first**: many projects have none, and it can name a manager the team left.
- **A Setting or a flag for the manager**: the lockfile already says it, and a Setting is one more value to keep in step.

## Decision Outcome

Chosen option: "The lockfile first", because the lockfile is what the team's installs write.

muxa checks at startup, in the directory it runs from:

- the lockfile, in this order: `bun.lock` or `bun.lockb` (bun), `yarn.lock` (yarn), `pnpm-lock.yaml` (pnpm), `package-lock.json` (npm); the first one found wins
- else Deno, when the directory has `deno.lock`, a `deno.json` or `deno.jsonc` with a `workspace` field, or a `deno.json` or `deno.jsonc` and no `package.json`: a Deno repo often has no lockfile until it has dependencies, the `workspace` field marks the monorepo, and npm runs nothing in a directory with no `package.json` (#57)
- else the `packageManager` field, when it names npm, yarn, pnpm, or bun before `@` (`pnpm@8.0.0` gives pnpm)
- else npm

When the picked manager is not in `PATH`, muxa uses npm, except for Deno: `npm run` cannot run a `deno.json` task, so muxa exits and says Deno is not installed. Scripts run as `<manager> run <script>`, `yarn run` included, so every manager gets the same form; Deno runs `deno task <task>`, which also runs a `package.json` script in a member with no `deno.json`.

### Consequences

- Good, because there is no Setting and no flag, and `-s` runs the script the way the team's installs do.
- Bad, because a directory with lockfiles of two managers gets the first one in the order, whatever its `packageManager` field says.
- Bad, because a user who wants another manager for one process writes it out with `-c` or `-w` (`-w frontend 'yarn dev'`).
