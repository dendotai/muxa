#!/usr/bin/env bun
// Turns the git hooks on. The root `prepare` script runs this file after every `bun install`.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

// CI runs each check as its own job, and a release push there would run `pre-push`.
if (process.env.CI && process.env.CI !== "false") process.exit(0);

// With no `.git` here, `git config` fails the install, or sets the hooks of a repo that this directory is only a part of.
if (!existsSync(".git")) process.exit(0);

// git reads its hooks from `.githooks/` in place of `.git/hooks/`.
const { status } = spawnSync("git", ["config", "--local", "core.hooksPath", ".githooks"], {
  stdio: "inherit",
});
process.exit(status ?? 1);
