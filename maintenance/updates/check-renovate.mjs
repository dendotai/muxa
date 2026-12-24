#!/usr/bin/env bun
// Fail when Renovate missed a version pin it is meant to update.
//
//   bun maintenance/updates/check-renovate.mjs <report.json> <unlisted-pins.json>
//
// <report.json> is the file Renovate writes with `reportType: file` (https://docs.renovatebot.com/self-hosted-configuration/#reporttype). <unlisted-pins.json> receives each pin Renovate found that maintenance/updates/renovate-pins.json lacks, for open-pins-pr.mjs, and is not written when there is none, so the workflow skips that step; such a pin fails nothing. Renovate skips a line its regex rule cannot match, and a file its ignore presets cover, and reports no error; what this compares is in maintenance/updates/README.md, "The check on each push".

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fail, PINS_LIST, pinPlace, readPackageFiles } from "./renovate-report.mjs";

const reported = readPackageFiles(process.argv[2]);
// The report names each file from the repo root, and the paths below are from the project's folder, which can be a subfolder of its repo. A file outside that folder is not this project's.
const folder = execFileSync("git", ["rev-parse", "--show-prefix"], { encoding: "utf8" }).trim();
const packageFiles = Object.fromEntries(
  Object.entries(reported).map(([manager, list]) => [
    manager,
    list
      .filter((f) => f.packageFile.startsWith(folder))
      .map((f) => ({ ...f, packageFile: f.packageFile.slice(folder.length) })),
  ]),
);
const filesOf = (manager) => new Set((packageFiles[manager] ?? []).map((f) => f.packageFile));

const problems = [];

const listed = new Set(JSON.parse(readFileSync(PINS_LIST, "utf8")).map(pinPlace));
const foundPins = (packageFiles.regex ?? []).flatMap((f) =>
  f.deps.map((d) => ({ file: f.packageFile, depName: d.depName })),
);
const found = new Set(foundPins.map(pinPlace));
for (const p of listed)
  if (!found.has(p))
    problems.push(
      `Renovate did not find ${p}: its regex rule in renovate.json no longer matches the line.`,
    );
const unlisted = foundPins.filter((p) => !listed.has(pinPlace(p)));
if (unlisted.length) writeFileSync(process.argv[3], JSON.stringify(unlisted));

const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);
// Renovate leaves a file with nothing to update out of its report, so such a file is not expected there.
const hasDeps = (file) => {
  const pkg = JSON.parse(readFileSync(file, "utf8"));
  return ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].some(
    (k) => Object.keys(pkg[k] ?? {}).length > 0,
  );
};
const hasActionPins = (file) =>
  /^\s*(-\s*)?uses:|^\s*runs-on:\s*\S*\d/m.test(readFileSync(file, "utf8"));
const expected = [
  ["bun", tracked.filter((f) => /(^|\/)package\.json$/.test(f) && hasDeps(f))],
  [
    "github-actions",
    tracked.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f) && hasActionPins(f)),
  ],
];
for (const [manager, files] of expected) {
  const seen = filesOf(manager);
  for (const file of files)
    if (!seen.has(file))
      problems.push(
        `Renovate's ${manager} manager skipped ${file}, so nothing in it gets update PRs; an ignorePaths preset or rule likely covers it.`,
      );
}

if (problems.length) fail(problems.join("\n"));
