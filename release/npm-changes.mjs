#!/usr/bin/env bun
// Say whether a release publishes the package to npm: it does when a file the package ships from changed since the previous release.
//
//   bun release/npm-changes.mjs <ref>
//
// <ref> is the release's tag, or a commit a later release would tag. In GitHub Actions the answer also goes to the step's `publish` output. RELEASING.md, "How npm publishing works", has the reasons.

import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

// The package's own directory, the root README that release.yml copies into it, and the root LICENSE with the script that writes it into the package's licence file. A new path whose change must reach npm joins this list.
const PUBLISHED_PATHS = [
  "packages/muxa",
  "README.md",
  "LICENSE",
  "release/write-package-license.mjs",
];

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

const lines = (text) => text.split("\n").filter(Boolean);

// Oldest first. Sorted by version, not by history: `dev` does not hold the merge commits on `main` that carry the tags.
function releaseTags(cwd) {
  return lines(git(cwd, "tag", "--list", "v*", "--sort=v:refname"));
}

function changedFiles(cwd, from, to) {
  return lines(git(cwd, "diff", "--name-only", from, to, "--", ...PUBLISHED_PATHS));
}

// `since` is the release before the one on `ref`, so a re-run of an older release compares as its first run did; a `ref` with no tag is compared with the newest release. `files` is null for the first release, which has nothing to compare with.
export function changesSincePreviousRelease({ cwd, ref }) {
  const tags = releaseTags(cwd);
  const own = new Set(lines(git(cwd, "tag", "--points-at", ref)));
  const ownIndex = tags.findIndex((tag) => own.has(tag));
  const since = (ownIndex === -1 ? tags.at(-1) : tags[ownIndex - 1]) ?? null;
  if (since === null) return { since: null, files: null, publishes: true };
  const files = changedFiles(cwd, since, ref);
  return { since, files, publishes: files.length > 0 };
}

if (import.meta.main) {
  const ref = process.argv[2];
  if (!ref) {
    console.error("Usage: bun release/npm-changes.mjs <ref>");
    process.exit(2);
  }
  const { since, files, publishes } = changesSincePreviousRelease({ cwd: process.cwd(), ref });

  if (files === null) {
    console.log("A release publishes to npm: it is the first release.");
  } else if (files.length === 0) {
    console.log(
      `A release publishes nothing to npm: no file of the package changed since ${since}.`,
    );
  } else {
    console.log(`A release publishes to npm: these files changed since ${since}:`);
    for (const file of files) console.log(`  ${file}`);
  }

  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `publish=${publishes}\n`);
  }
}
