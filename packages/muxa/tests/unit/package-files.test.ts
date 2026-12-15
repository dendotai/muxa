import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import * as path from "node:path";
import { expect, test } from "vitest";
import { OPTIONS } from "@/options";
import { parseArguments } from "@/parser";
import { shellWords } from "@/shell";

const packageDir = path.join(import.meta.dirname, "..", "..");

// `--ignore-scripts` skips `prepack`, whose build would replace dist/ under the tests that run it; the global setup built it already.
test("the npm package holds only what a user of the CLI and of its parser needs", {
  timeout: 30_000,
}, () => {
  const output = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd: packageDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  // npm 12 prints an object with the package's name as its one key; older npm prints an array
  const packed = JSON.parse(output) as Record<string, { files: { path: string }[] }>;
  const files = Object.values(packed)[0]?.files ?? [];

  expect(files.map((file) => file.path).sort()).toEqual([
    "LICENSE.md",
    "README.md",
    "dist/exports/parser.d.ts",
    "dist/exports/parser.js",
    "dist/image-name.d.ts",
    "dist/index.js",
    "dist/list-text.d.ts",
    "dist/options.d.ts",
    "dist/parser.d.ts",
    "dist/shell.d.ts",
    "dist/wait-order.d.ts",
    "package.json",
  ]);
});

test("the package's licence file holds muxa's licence and one entry per bundled library", () => {
  const license = readFileSync(path.join(packageDir, "LICENSE.md"), "utf8");
  const built = readFileSync(path.join(packageDir, "dist", "index.js"), "utf8");
  // Bun marks each bundled file with a `// <path>` comment, so these are the libraries the built file holds.
  const bundled = new Set(
    [...built.matchAll(/^\/\/ .*node_modules\/((?:@[^/\n]+\/)?[^/\n]+)\//gm)].map(
      ([, name]) => name,
    ),
  );

  expect(license).toContain(
    readFileSync(path.join(packageDir, "..", "..", "LICENSE"), "utf8").trim(),
  );
  expect(bundled.size).toBeGreaterThan(0);
  for (const name of bundled) expect(license).toContain(`\n## ${name}\n`);
});

test("@den-ai/muxa/parser reads a command line as muxa's source does", async () => {
  // The typecheck runs before the build writes dist, so the import takes its types from the source.
  const specifier = "@den-ai/muxa/parser";
  const built = (await import(specifier)) as typeof import("../../src/exports/parser");
  const text = "muxa -s api dev -s ./web dev -c 'docker compose up postgres' db";

  expect(built.shellWords(text)).toEqual(shellWords(text));
  expect(built.parseArguments(shellWords(text).slice(1))).toEqual(
    parseArguments(shellWords(text).slice(1)),
  );
  expect(built.OPTIONS).toEqual(OPTIONS);
});
