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

/** The packages Renovate already waited for: every `package.json` that lists one has an exact version. With a range in one of them, bun picks the version itself, so its wait holds. */
export function packagesPinnedExactly(lockText) {
  const { workspaces = {} } = parseLock(lockText);
  const listed = Object.values(workspaces).flatMap((workspace) =>
    dependencyFields.flatMap((field) => Object.entries(workspace[field] ?? {})),
  );
  const ranges = new Set(
    listed.filter(([, value]) => !/^\d+\.\d+\.\d+[^\s|]*$/.test(value)).map(([n]) => n),
  );
  return [...new Set(listed.map(([name]) => name))].filter((name) => !ranges.has(name)).sort();
}

export const blockedPackages = (output) =>
  [...output.matchAll(/found for specifier "([^"]+)" \(blocked by minimum-release-age/g)].map(
    (m) => m[1],
  );

// `bun audit fix` moves each package with a security hole to the lowest version without it that every parent's range allows, also when that version is younger than the wait, and no other package gets in younger. It exits with 1 for a hole it cannot fix too, so its answer tells a failure from that.
function installSecurityFixes(lockPath, bun) {
  const { stdout, output } = bun("audit", "fix", "--json");
  let fixes;
  try {
    ({ fixes } = JSON.parse(stdout));
  } catch {}
  if (!fixes) return { failure: output };
  for (const { name, from, to, newerThanMinimumReleaseAge } of fixes)
    if (newerThanMinimumReleaseAge)
      console.log(
        `${lockPath}: ${name} ${from} \u2192 ${to} gets in younger than the wait, because it fixes a security hole.`,
      );
  return { movedListed: fixes.some(({ packageJson }) => packageJson.length) };
}

function resolveAgain(dir, seconds) {
  const lockPath = join(dir, "bun.lock");
  const oldLock = readFileSync(lockPath, "utf8");
  const manifests = Object.keys(parseLock(oldLock).workspaces)
    .map((folder) => join(dir, folder, "package.json"))
    .filter((path) => existsSync(path))
    .map((path) => [path, readFileSync(path, "utf8")]);
  const restoreManifests = () => {
    for (const [path, text] of manifests) writeFileSync(path, text);
  };
  const bun = (...args) => {
    const command = [...args, "--ignore-scripts", `--minimum-release-age=${seconds}`];
    const { error, status, stdout, stderr } = spawnSync("bun", command, {
      cwd: dir,
      encoding: "utf8",
      maxBuffer: Infinity,
    });
    return { status, stdout, output: error?.message ?? `${stdout}${stderr}` };
  };
  const stop = (command, output) => {
    restoreManifests();
    writeFileSync(lockPath, oldLock);
    console.error(
      `${output}\n${command} in ${dir} failed while resolving ${lockPath} again, so ${lockPath} is back as it was; the output above says why.`,
    );
    process.exit(1);
  };
  // A package with an exact version skips bun's wait: Renovate already waited for it, and a `[SECURITY]` or own `@den-ai` update skips that wait on purpose.
  const outOfWait = packagesPinnedExactly(oldLock);
  // Each round adds the packages the last one blocked, so the rounds end.
  const install = () => {
    for (;;) {
      const { status, output } = bun(
        "install",
        `--minimum-release-age-excludes=${outOfWait.join(",")}`,
      );
      if (status === 0) return;
      const blocked = blockedPackages(output).filter((name) => !outOfWait.includes(name));
      if (!blocked.length) stop("bun install", output);
      console.log(
        `${lockPath}: ${blocked.join(", ")} gets in younger than the wait, because a listed package needs that version.`,
      );
      outOfWait.push(...blocked);
    }
  };
  rmSync(lockPath);
  install();
  const { failure, movedListed } = installSecurityFixes(lockPath, bun);
  if (failure !== undefined) stop("bun audit fix", failure);
  // `bun audit fix` moves an exact version in a package.json too. Renovate moves those, in a `[SECURITY]` PR, so they go back, and the install keeps the other fixes.
  if (movedListed) {
    restoreManifests();
    install();
  }
}

if (import.meta.main) {
  const root = projectRoot();
  const { minimumReleaseAge } = JSON.parse(readFileSync(join(root, "renovate.json"), "utf8"));
  const seconds = releaseAgeSeconds(minimumReleaseAge);
  for (const dir of [root, join(root, ".github")])
    if (existsSync(join(dir, "bun.lock"))) resolveAgain(dir, seconds);
}
