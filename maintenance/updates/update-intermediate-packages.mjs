#!/usr/bin/env bun
// Move every intermediate package in bun.lock and .github/bun.lock to the newest version its parents' ranges allow, and leave each package.json as it is; why and how long a package waits: "Intermediate packages" in maintenance/updates/README.md.
//
//   bun maintenance/updates/update-intermediate-packages.mjs
//
// Renovate runs it first in every rule with tasks (renovate.json), from that rule's working folder.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseLock, projectRoot } from "./bun-lock.mjs";

const unitSeconds = { minute: 60, hour: 3_600, day: 86_400, week: 604_800 };

export function releaseAgeSeconds(text) {
  const match = /^(\d+)\s*(minute|hour|day|week)s?$/.exec(text.trim());
  if (!match)
    throw new Error(
      `renovate.json minimumReleaseAge "${text}" is not in the form "<number> <minutes|hours|days|weeks>".`,
    );
  return Number(match[1]) * unitSeconds[match[2]];
}

const dependencyFields = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];

export function allListedPackages(lockText) {
  const { workspaces = {} } = parseLock(lockText);
  const names = Object.values(workspaces).flatMap((workspace) =>
    dependencyFields.flatMap((field) => Object.keys(workspace[field] ?? {})),
  );
  return [...new Set(names)].sort();
}

export const blockedPackages = (output) =>
  [...output.matchAll(/found for specifier "([^"]+)" \(blocked by minimum-release-age/g)].map(
    (m) => m[1],
  );

function resolveAgain(dir, seconds) {
  const lockPath = join(dir, "bun.lock");
  const oldLock = readFileSync(lockPath, "utf8");
  // A listed package skips bun's wait: Renovate already waited for it, and a `[SECURITY]` or own `@den-ai` update skips that wait on purpose.
  const outOfWait = allListedPackages(oldLock);
  rmSync(lockPath);
  // Each round adds the packages the last one blocked, so the rounds end.
  for (;;) {
    const { error, status, stdout, stderr } = spawnSync(
      "bun",
      [
        "install",
        "--ignore-scripts",
        `--minimum-release-age=${seconds}`,
        `--minimum-release-age-excludes=${outOfWait.join(",")}`,
      ],
      { cwd: dir, encoding: "utf8", maxBuffer: Infinity },
    );
    const output = error?.message ?? `${stdout}${stderr}`;
    if (status === 0) return;
    const blocked = blockedPackages(output).filter((name) => !outOfWait.includes(name));
    if (!blocked.length) {
      writeFileSync(lockPath, oldLock);
      console.error(
        `${output}\nbun install in ${dir} failed while resolving ${lockPath} again, so ${lockPath} is back as it was; the output above names the package.`,
      );
      process.exit(1);
    }
    console.log(
      `${lockPath}: ${blocked.join(", ")} gets in younger than the wait, because a listed package needs that version.`,
    );
    outOfWait.push(...blocked);
  }
}

if (import.meta.main) {
  const root = projectRoot();
  const { minimumReleaseAge } = JSON.parse(readFileSync(join(root, "renovate.json"), "utf8"));
  const seconds = releaseAgeSeconds(minimumReleaseAge);
  for (const dir of [root, join(root, ".github")])
    if (existsSync(join(dir, "bun.lock"))) resolveAgain(dir, seconds);
}
