#!/usr/bin/env bun
// Write the date of the workerd version in bun.lock into a Worker's config file (`1.20260625.1` → `2026-06-25`).
//
//   bun maintenance/updates/compatibility-date.mjs <config file>
//   bun maintenance/updates/compatibility-date.mjs apps/web/cloudflare.config.ts
//
// Renovate runs it in every update PR that bumps a package that brings workerd (renovate.json), so prod runs the date the PR's checks ran: the local runtime falls back to the newest date it supports, which a hand-set date can trail or pass.

import { readFileSync, writeFileSync } from "node:fs";
import { parseLock } from "./bun-lock.mjs";

const configPath = process.argv[2];
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

if (!configPath) fail("usage: bun maintenance/updates/compatibility-date.mjs <config file>");

const { packages } = parseLock(readFileSync("bun.lock", "utf8"));
// Each entry's first element is `<name>@<version>`; the entry's key is not the name for a nested copy (`parent/name`).
const versions = [
  ...new Set(
    Object.values(packages)
      .map(([id]) => id)
      .filter((id) => id.startsWith("workerd@"))
      .map((id) => id.slice("workerd@".length)),
  ),
];
if (versions.length !== 1)
  fail(
    versions.length
      ? `bun.lock resolves workerd ${versions.join(" and ")}: the packages that bring it disagree, so no one date fits. Bump them to versions that share one workerd.`
      : "bun.lock resolves no workerd, so there is no runtime date to write.",
  );

const dateParts = versions[0].match(/^\d+\.(\d{4})(\d{2})(\d{2})\.\d+$/);
if (!dateParts)
  fail(`workerd ${versions[0]} is not in the form 1.YYYYMMDD.N, so it names no date.`);
const date = `${dateParts[1]}-${dateParts[2]}-${dateParts[3]}`;

// A text edit, so the file's comments and layout stay. The key must start its line, so the same text in a comment is never the one rewritten.
const config = readFileSync(configPath, "utf8");
const datePattern = /^(\s*(?:compatibilityDate|"compatibility_date"):\s*")[^"]*(")/m;
if (!datePattern.test(config))
  fail(`${configPath} has no compatibilityDate or "compatibility_date" line to rewrite.`);
const updated = config.replace(datePattern, `$1${date}$2`);
if (updated !== config) {
  writeFileSync(configPath, updated);
  console.log(
    `${configPath}: the compatibility date is now ${date}, the date of workerd ${versions[0]}.`,
  );
}
