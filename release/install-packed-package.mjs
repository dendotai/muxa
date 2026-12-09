#!/usr/bin/env bun
// Check that the npm package works for a user who installs it: pack it, install the packed file into an empty directory, and run `muxa --version` there.
//
//   bun release/install-packed-package.mjs
//
// The tests run inside the repo, where every library is installed, so only this check sees a library missing from `dependencies` or a `bin` that names no file. The install needs the network, so the root `bun run test` does not run it. Stdout holds only the packed file's path, so the release publishes the file this check installed; every message goes to stderr.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..", "packages", "muxa");
const { name, version } = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));

function run(command, args, cwd) {
  return execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

// `prepack` builds, and its output shares stdout with npm's, so the packed file is read from the directory.
const packDir = mkdtempSync(join(tmpdir(), "muxa-pack-"));
run("npm", ["pack", "--pack-destination", packDir], packageDir);
const tarball = join(packDir, readdirSync(packDir)[0]);

const installDir = mkdtempSync(join(tmpdir(), "muxa-install-"));
try {
  writeFileSync(join(installDir, "package.json"), JSON.stringify({ private: true }));
  run("npm", ["install", "--no-audit", "--no-fund", tarball], installDir);
  const command = join(installDir, "node_modules", ".bin", "muxa");
  if (!existsSync(command)) {
    fail(`The installed ${name} has no \`muxa\` command: \`bin\` names a file the package lacks.`);
  }
  const printed = run(command, ["--version"], installDir).trim();
  if (printed !== version) {
    fail(`The installed ${name} printed "${printed}" for --version, not "${version}".`);
  }
  console.error(`The installed ${name} runs and prints ${version}.`);
} finally {
  rmSync(installDir, { recursive: true, force: true });
}

console.log(tarball);
