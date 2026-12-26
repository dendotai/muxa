#!/usr/bin/env bun
// Run Renovate, and run it again while an update PR holds a version that another listed package does not allow; how a version is held back is in maintenance/updates/README.md, "A version another package does not allow".
//
//   RENOVATE_TOKEN=… bun maintenance/updates/run-renovate.mjs
//
// It runs in the checkout of the PRs' base branch, and Renovate's own settings come from the RENOVATE_* variables of the step.

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import semver from "semver";
import { installedKey, namesInKey, parseLock } from "./bun-lock.mjs";
import { fail, readBranches } from "./renovate-report.mjs";

const MOST_EXTRA_RUNS = 3;
const COMMENT_MARK = "<!-- held-versions -->";
const LOCKS = ["bun.lock", ".github/bun.lock"];

const versionIn = (id) => id.slice(id.lastIndexOf("@") + 1);

const listedBy = (workspace) =>
  ["dependencies", "devDependencies", "optionalDependencies"].flatMap((field) =>
    Object.keys(workspace[field] ?? {}),
  );

const pathOf = (folder, workspace) => (folder === "" ? [] : [workspace.name]);

/** @returns {Map<string, string[]>} the installed versions of each package that a package.json lists */
export function listedVersions(locks) {
  const versions = new Map();
  for (const { workspaces, packages } of locks)
    for (const [folder, workspace] of Object.entries(workspaces))
      for (const name of listedBy(workspace)) {
        const key = installedKey(packages, pathOf(folder, workspace), name);
        const version = key && versionIn(packages[key][0]);
        if (!semver.valid(version)) continue;
        versions.set(name, [...new Set([...(versions.get(name) ?? []), version])]);
      }
  return versions;
}

/** @returns {{ asker: string, askerVersion: string, needs: string, range: string, version: string }[]} each listed package whose `peerDependencies` leave out the version of another listed package. bun installs such a pair with no error. */
export function pairsThatDoNotFit(locks) {
  const pairs = new Map();
  for (const { workspaces, packages } of locks) {
    const listedAnywhere = new Set(Object.values(workspaces).flatMap(listedBy));
    for (const [folder, workspace] of Object.entries(workspaces)) {
      const path = pathOf(folder, workspace);
      const listedHere = listedBy(workspace);
      for (const asker of listedHere) {
        const key = installedKey(packages, path, asker);
        if (!key) continue;
        const [id, , info] = packages[key];
        for (const [needs, range] of Object.entries(info?.peerDependencies ?? {})) {
          if (!listedAnywhere.has(needs)) continue;
          // A peer is the copy of the package that lists the asker.
          const from = listedHere.includes(needs) ? path : namesInKey(key);
          const needsKey = installedKey(packages, from, needs);
          const version = needsKey && versionIn(packages[needsKey][0]);
          if (!semver.valid(version) || !semver.validRange(range)) continue;
          if (semver.satisfies(version, range)) continue;
          pairs.set(`${asker} ${needs}`, {
            asker,
            askerVersion: versionIn(id),
            needs,
            range,
            version,
          });
        }
      }
    }
  }
  return [...pairs.values()];
}

const same = (a) => (b) => a.asker === b.asker && a.needs === b.needs;

// Each part of one range with each part of the other, because Renovate takes one range per package.
const inBoth = (ranges) =>
  ranges
    .map((range) => new semver.Range(range).range.split("||"))
    .reduce((one, other) => one.flatMap((a) => other.map((b) => `${a} ${b}`.trim())))
    .join(" || ") || "*";

const allowedBy = ({ ranges, stay }) => (stay ? stay.join(" || ") : inBoth([...ranges.values()]));

/** Add to `holds` what makes `pair` fit: the range the asker allows, or, when a run with that range did not make the pair fit, the version the asker has on the base branch. */
export function holdBack(holds, pair, baseVersions) {
  const { asker, askerVersion, needs, range, version } = pair;
  const onBase = baseVersions.get(asker) ?? [askerVersion];
  const askerMoved = !onBase.includes(askerVersion);
  // Another pair of this round already sends the asker back, and its older version has a range of its own.
  if (askerMoved && holds.get(asker)?.stay) return;
  const hold = holds.get(needs) ?? { ranges: new Map(), refused: version, pair };
  const others = [...hold.ranges].filter(([name]) => name !== asker).map(([, r]) => r);
  // `minVersion` is null for a range no version is in.
  const canFit = semver.minVersion(inBoth([...others, range])) !== null;
  if (!hold.stay && hold.ranges.get(asker) !== range && canFit) {
    hold.ranges.set(asker, range);
    holds.set(needs, hold);
    return;
  }
  if (!askerMoved) {
    holds.set(needs, { ...hold, stay: baseVersions.get(needs) ?? [version] });
    return;
  }
  for (const [name, { ranges, stay }] of holds) {
    ranges.delete(asker);
    if (!ranges.size && !stay) holds.delete(name);
  }
  const old = holds.get(asker);
  holds.set(asker, {
    ranges: old?.ranges ?? new Map(),
    refused: old?.refused ?? askerVersion,
    pair,
    stay: onBase,
  });
}

export const packageRules = (holds) =>
  [...holds].map(([name, hold]) => ({
    matchPackageNames: [name],
    allowedVersions: allowedBy(hold),
  }));

const code = (text) => `\`${text}\``;

// A `|` ends a table cell, also inside a code span.
const cell = (text) => code(text.replaceAll("|", "\\|"));

const pairLine = ({ asker, askerVersion, needs, range, version }) =>
  `- ${code(`${asker} ${askerVersion}`)} allows ${code(`${needs} ${range}`)}, and the version here is ${code(version)}.`;

/** @returns {string} the comment on an update PR, empty when there is nothing to say */
export function commentText({ holds, versions, notFitting, onBase }) {
  const parts = [];
  if (holds.size)
    parts.push(
      [
        "These updates are held back, because another package does not allow the newer version yet. Each Renovate run tries them again.",
        "",
        "| Package | Version here | Held back | Why |",
        "| --- | --- | --- | --- |",
        ...[...holds].map(([name, { refused, pair, stay }]) => {
          const why =
            name === pair.needs
              ? `${cell(`${pair.asker} ${pair.askerVersion}`)} allows only ${cell(pair.range)}`
              : `It needs ${cell(`${pair.needs} ${pair.range}`)}, and no version of it fits the other packages`;
          const here = (versions.get(name) ?? stay ?? ["none"]).map(cell).join(", ");
          return `| ${cell(name)} | ${here} | ${cell(refused)} | ${why} |`;
        }),
      ].join("\n"),
    );
  if (notFitting.length)
    parts.push(
      [
        "These packages in this PR do not fit together. Fix them before the merge:",
        "",
        ...notFitting.map(pairLine),
      ].join("\n"),
    );
  if (onBase.length)
    parts.push(
      [
        "These packages did not fit together before this PR either:",
        "",
        ...onBase.map(pairLine),
      ].join("\n"),
    );
  return parts.join("\n\n");
}

if (import.meta.main) {
  const repo = process.env.RENOVATE_REPOSITORIES;
  const run = (command, args, options) => {
    const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: Infinity, ...options });
    if (result.error) fail(`${command} did not start: ${result.error.message}`);
    return result;
  };
  const gh = (args, input) => {
    const { status, stdout, stderr } = run("gh", args, {
      input,
      env: { ...process.env, GH_TOKEN: process.env.RENOVATE_TOKEN },
    });
    if (status) fail(`gh ${args.join(" ")} failed: ${stderr}`);
    return stdout;
  };

  const reports = mkdtempSync(join(process.env.RUNNER_TEMP, "renovate-report-"));
  let runs = 0;
  const runRenovate = (holds, remake) => {
    const report = join(reports, `${++runs}.json`);
    const { status } = run(".github/node_modules/.bin/renovate", [], {
      stdio: "inherit",
      env: {
        ...process.env,
        // Without it, Renovate exits with 0 when it stopped before any PR, such as on an invalid renovate.json.
        RENOVATE_EXIT_CODE_FOR_ERRORS: "true",
        RENOVATE_REPORT_TYPE: "file",
        RENOVATE_REPORT_PATH: report,
        ...(remake.length && {
          RENOVATE_PACKAGE_RULES: JSON.stringify(packageRules(holds)),
          // Without it, Renovate leaves an update that drops out of its list in the open PR.
          RENOVATE_CHECKED_BRANCHES: JSON.stringify(remake),
        }),
      },
    });
    if (status !== 0) process.exit(status ?? 1);
    return readBranches(report);
  };

  // The API names a file from the repo root, which is above this folder when the project sits in a subfolder of its repo.
  const folder = run("git", ["rev-parse", "--show-prefix"]).stdout.trim();
  const locks = LOCKS.filter((path) => existsSync(path));
  const baseLocks = locks.map((path) => parseLock(readFileSync(path, "utf8")));
  const baseVersions = listedVersions(baseLocks);
  const basePairs = pairsThatDoNotFit(baseLocks);
  const readPr = (branch) => {
    const prLocks = locks.map((path) =>
      parseLock(
        gh([
          "api",
          "-H",
          "Accept: application/vnd.github.raw",
          `repos/${repo}/contents/${folder}${path}?ref=${encodeURIComponent(branch.branchName)}`,
        ]),
      ),
    );
    const pairs = pairsThatDoNotFit(prLocks);
    return {
      ...branch,
      versions: listedVersions(prLocks),
      notFitting: pairs.filter((pair) => !basePairs.some(same(pair))),
      onBase: pairs.filter((pair) => basePairs.some(same(pair))),
    };
  };
  // A new build throws away the commits by hand in an edited PR, and a security fix waits for a person's decision, not for another package.
  const canRemake = ({ result, prTitle }) =>
    result !== "pr-edited" && !prTitle.includes("[SECURITY]");

  const holds = new Map();
  let remake = [];
  let branches;
  let prs;
  for (;;) {
    branches = runRenovate(holds, remake);
    prs = branches.filter(({ prNo }) => prNo).map(readPr);
    const toFix = prs.filter((pr) => pr.notFitting.length && canRemake(pr));
    if (!toFix.length || runs > MOST_EXTRA_RUNS) break;
    for (const pair of toFix.flatMap((pr) => pr.notFitting)) holdBack(holds, pair, baseVersions);
    remake = [...new Set([...remake, ...toFix.map((pr) => pr.branchName)])];
    console.log(
      `Renovate runs again, because a version in ${remake.join(", ")} is one another package does not allow: ${JSON.stringify(packageRules(holds))}`,
    );
  }

  const problems = branches
    .filter(({ result }) => result === "error")
    .map(
      ({ branchName }) =>
        `Renovate could not update ${branchName}; its log above says why, and "Enable debug logging" on a re-run says more.`,
    );
  for (const pr of prs) {
    const heldHere = remake.includes(pr.branchName) ? holds : new Map();
    const text = commentText({ ...pr, holds: heldHere });
    const comments = `repos/${repo}/issues/${pr.prNo}/comments`;
    const old = gh([
      "api",
      "--paginate",
      comments,
      "--jq",
      `.[] | select(.body | startswith("${COMMENT_MARK}")) | .id`,
    ])
      .split("\n")
      .find(Boolean);
    const one = `repos/${repo}/issues/comments/${old}`;
    if (text)
      gh(
        ["api", "-X", old ? "PATCH" : "POST", old ? one : comments, "--input", "-"],
        JSON.stringify({ body: `${COMMENT_MARK}\n${text}` }),
      );
    else if (old) gh(["api", "-X", "DELETE", one]);
    if (text) console.log(`${pr.branchName}:\n${text}`);
    if (pr.notFitting.length && canRemake(pr))
      problems.push(
        `After ${MOST_EXTRA_RUNS} more runs, ${pr.branchName} still holds versions that do not fit; the comment on PR ${pr.prNo} names them.`,
      );
  }
  if (problems.length) fail(problems.join("\n"));
}
