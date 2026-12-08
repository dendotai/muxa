import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import * as path from "node:path";
import { expect, test } from "vitest";

const packageDir = path.join(import.meta.dirname, "..", "..");

// `--ignore-scripts` skips `prepack`, whose build would replace dist/ under the tests that run it; the global setup built it already.
test("the npm package holds only what a user of the CLI needs", { timeout: 30_000 }, () => {
  const output = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd: packageDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const [{ files }] = JSON.parse(output) as [{ files: { path: string }[] }];

  expect(files.map((file) => file.path).sort()).toEqual([
    "LICENSE",
    "README.md",
    "dist/index.js",
    "package.json",
  ]);
});

// npm packs only a LICENSE inside the package's directory, so the package keeps a copy of the repo's.
test("the package's LICENSE is the repo's LICENSE", () => {
  const repoLicense = readFileSync(path.join(packageDir, "..", "..", "LICENSE"), "utf8");

  expect(readFileSync(path.join(packageDir, "LICENSE"), "utf8")).toBe(repoLicense);
});
