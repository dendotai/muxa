#!/usr/bin/env bun
// Print a note when a PR lets unit tests run less code: a new exception, a higher number in one, or a source file that no longer counts (README.md).
//
//   bun checks/tests/longer-exceptions.mjs <base commit>
//
// Run it in the project's root. The `unit-test-exceptions` job of the `test` workflow writes the output into the folder that checks/ci/needs-human.mjs reads. It prints nothing when no note applies.

import { execFileSync } from "node:child_process";
import { existsSync, globSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { amount, countedFiles, KINDS } from "./counted-files.mjs";

/** The options of the 100% check in each workspace of the project in `root`, by the workspace's folder. */
async function checksIn(root) {
  const configs = globSync("{.,{apps,packages}/*}/vitest.config.ts", { cwd: root });
  const found = await Promise.all(
    configs.map(async (path) => {
      const { default: config } = await import(resolve(root, path));
      const [, options] = config.test?.coverage?.reporter?.[0] ?? [];
      return [dirname(path), options];
    }),
  );
  return new Map(found.filter(([, options]) => options?.exceptions));
}

const project = process.cwd();
const base = mkdtempSync(join(tmpdir(), "base-commit-"));
const notes = [];
try {
  // The whole base commit, so its configs read the shared settings of that commit.
  execFileSync("tar", ["-xf", "-", "-C", base], {
    input: execFileSync("git", ["archive", process.argv[2]], { maxBuffer: 2 ** 30 }),
  });
  // A workspace's config imports packages that only its own node_modules has.
  for (const packages of globSync("{.,{apps,packages}/*}/node_modules", { cwd: project })) {
    if (existsSync(join(base, dirname(packages))))
      symlinkSync(join(project, packages), join(base, packages));
  }
  const [before, after] = [await checksIn(base), await checksIn(project)];

  for (const [folder, { exceptions }] of after) {
    for (const [file, exception] of Object.entries(exceptions)) {
      const old = before.get(folder)?.exceptions[file];
      const higher = KINDS.filter((kind) => (exception[kind] ?? 0) > (old?.[kind] ?? 0));
      if (!old || higher.length > 0) {
        const numbers = KINDS.filter((kind) => exception[kind])
          .map((kind) => `${amount(exception[kind], kind)}${old ? ` (was ${old[kind] ?? 0})` : ""}`)
          .join(", ");
        notes.push(
          `\`${join(folder, file)}\`: ${numbers}; ${exception.reason}, covered by \`${exception.test}\``,
        );
      }
    }
  }
  for (const [folder, options] of before) {
    const root = join(project, folder);
    const { include, exclude } = after.get(folder) ?? { include: [], exclude: [] };
    const counted = new Set(countedFiles({ root, include, exclude }));
    for (const file of countedFiles({ root, ...options })) {
      if (!counted.has(file)) notes.push(`\`${join(folder, file)}\`: no longer counts`);
    }
  }
} finally {
  rmSync(base, { recursive: true, force: true });
}
if (notes.length > 0) {
  console.log(
    `## Unit tests run less code\n\nThis PR lets this code go without a unit test. Merge it only with an explicit yes:\n\n${notes.map((note) => `- ${note}`).join("\n")}`,
  );
}
