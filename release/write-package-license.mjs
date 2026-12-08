#!/usr/bin/env bun
// Write the licence file the npm package ships: muxa's own licence, then the licence of each library the build copied into dist/index.js. Their licences ask for the text in each copy.
//
//   bun release/write-package-license.mjs
//
// The `build` script of packages/muxa runs it after the bundle exists. The shape is the one of Vite's LICENSE.md.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..", "packages", "muxa");
const built = readFileSync(join(packageDir, "dist", "index.js"), "utf8");

// Bun marks each bundled file with a `// <path>` comment, relative to the package's directory. The directory after the last `node_modules/` is the library's own, also for a library nested inside another one's.
const libraryDirs = new Set(
  [...built.matchAll(/^\/\/ (.*node_modules\/(?:@[^/\n]+\/)?[^/\n]+)\//gm)].map(([, dir]) =>
    join(packageDir, dir),
  ),
);

const personName = (person) =>
  typeof person === "string" ? person.replace(/\s*[<(].*$/, "") : person?.name;

// `git+https://github.com/o/r.git` and `github:o/r` both become `https://github.com/o/r`.
function repositoryUrl(repository) {
  const url = typeof repository === "string" ? repository : repository?.url;
  return url
    ?.replace(/^git\+/, "")
    .replace(/\.git$/, "")
    .replace(/^github:/, "https://github.com/");
}

function entry(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const licenseFile = readdirSync(dir).find((file) => /^licen[cs]e/i.test(file));
  if (!licenseFile) {
    throw new Error(`${manifest.name} is in dist/index.js and has no licence file in ${dir}`);
  }
  const text = readFileSync(join(dir, licenseFile), "utf8").trim();
  const lines = [`## ${manifest.name}`, `License: ${manifest.license}`];
  const author = personName(manifest.author);
  if (author) lines.push(`By: ${author}`);
  const repository = repositoryUrl(manifest.repository);
  if (repository) lines.push(`Repository: ${repository}`);
  const quoted = text.split("\n").map((line) => (line ? `> ${line}` : ">"));
  return { name: manifest.name, license: manifest.license, text: [...lines, "", ...quoted] };
}

const entries = [...libraryDirs].map(entry).sort((a, b) => a.name.localeCompare(b.name));
const licenses = [...new Set(entries.map(({ license }) => license))].sort();

const file = [
  "# muxa license",
  "",
  "muxa is released under the MIT license:",
  "",
  readFileSync(join(packageDir, "..", "..", "LICENSE"), "utf8").trim(),
  "",
  "# Licenses of bundled dependencies",
  "",
  "The published muxa artifact additionally contains code with the following licenses:",
  licenses.join(", "),
  "",
  "# Bundled dependencies:",
  "",
  entries
    .map(({ text }) => text.join("\n"))
    .join("\n\n---------------------------------------\n\n"),
  "",
];

writeFileSync(join(packageDir, "LICENSE.md"), file.join("\n"));
