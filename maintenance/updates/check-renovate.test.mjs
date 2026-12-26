import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";

const pins = [
  { file: "packages/api/e2e/CONVEX_LOCAL_BACKEND_VERSION", depName: "convex-local-backend" },
  { file: ".github/workflows/deploy.yml", depName: "semantic-release" },
];

const files = {
  "package.json": JSON.stringify({ devDependencies: { typescript: "5.9.3" } }),
  "bun.lock": "{}",
  "packages/api/package.json": JSON.stringify({ dependencies: { convex: "1.0.0" } }),
  "packages/api/e2e/CONVEX_LOCAL_BACKEND_VERSION": "precompiled-2026-10-10-bb95347\n",
  ".github/workflows/deploy.yml":
    "jobs:\n  deploy:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: bunx semantic-release@25.0.9\n",
};

// The report shape Renovate writes with `reportType: file`: per repository, the package files each manager found.
function report(packageFiles) {
  return {
    problems: [],
    repositories: { "acme/acme-com": { problems: [], branches: [], packageFiles } },
  };
}

const found = {
  bun: [
    { packageFile: "package.json", deps: [] },
    { packageFile: "packages/api/package.json", deps: [] },
  ],
  "github-actions": [{ packageFile: ".github/workflows/deploy.yml", deps: [] }],
  regex: [
    {
      packageFile: "packages/api/e2e/CONVEX_LOCAL_BACKEND_VERSION",
      deps: [{ depName: "convex-local-backend" }],
    },
    { packageFile: ".github/workflows/deploy.yml", deps: [{ depName: "semantic-release" }] },
  ],
};

function check({
  tree = files,
  list = pins,
  packageFiles = found,
  reportText = JSON.stringify(report(packageFiles)),
  folder = "",
} = {}) {
  const repo = mkdtempSync(join(tmpdir(), "check-renovate-test-"));
  const dir = join(repo, folder);
  for (const [path, content] of Object.entries(tree)) {
    mkdirSync(join(dir, dirname(path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  mkdirSync(join(dir, "maintenance/updates"), { recursive: true });
  writeFileSync(join(dir, "maintenance/updates/renovate-pins.json"), JSON.stringify(list));
  spawnSync("git", ["init", "-q"], { cwd: repo });
  spawnSync("git", ["add", "."], { cwd: repo });
  const reportPath = join(dir, "renovate-report.json");
  if (reportText) writeFileSync(reportPath, reportText);
  const unlistedPath = join(dir, "unlisted-pins.json");
  const run = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "check-renovate.mjs"), reportPath, unlistedPath],
    {
      cwd: dir,
      encoding: "utf8",
    },
  );
  const unlisted = existsSync(unlistedPath) ? JSON.parse(readFileSync(unlistedPath, "utf8")) : null;
  rmSync(repo, { recursive: true });
  return { status: run.status, output: run.stdout + run.stderr, unlisted };
}

describe("check-renovate", () => {
  test("passes silently when Renovate found every listed place and every package file", () => {
    expect(check()).toEqual({ status: 0, output: "", unlisted: null });
  });

  test("fails, naming the place, when Renovate did not find a listed version pin", () => {
    const result = check({ packageFiles: { ...found, regex: found.regex.slice(0, 1) } });
    expect(result.status).toBe(1);
    expect(result.output).toContain("semantic-release in .github/workflows/deploy.yml");
  });

  test("passes, and writes the pin for the PR, when Renovate found a version pin the list misses", () => {
    expect(check({ list: pins.slice(0, 1) })).toEqual({
      status: 0,
      output: "",
      unlisted: [{ file: ".github/workflows/deploy.yml", depName: "semantic-release" }],
    });
  });

  test("fails when Renovate lost one of two listed pins with one name in one file", () => {
    const result = check({ list: [...pins, pins[1]] });
    expect(result.status).toBe(1);
    expect(result.output).toContain(
      "did not find semantic-release in .github/workflows/deploy.yml",
    );
  });

  test("passes, and writes the pin for the PR, when Renovate found a second pin with a listed name in the same file", () => {
    const deps = [{ depName: "semantic-release" }, { depName: "semantic-release" }];
    const regex = [found.regex[0], { ...found.regex[1], deps }];
    expect(check({ packageFiles: { ...found, regex } })).toEqual({
      status: 0,
      output: "",
      unlisted: [pins[1]],
    });
  });

  test("fails, naming the file, when Renovate skipped a package.json or a workflow", () => {
    const result = check({
      packageFiles: { ...found, bun: found.bun.slice(0, 1), "github-actions": [] },
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain("packages/api/package.json");
    expect(result.output).toContain(".github/workflows/deploy.yml");
  });

  test("fails, naming every pin and workflow, when the report lacks the managers that read them", () => {
    const result = check({ packageFiles: { bun: found.bun } });
    expect(result.status).toBe(1);
    expect(result.output).toContain("did not find convex-local-backend in packages/api/e2e");
    expect(result.output).toContain(
      "did not find semantic-release in .github/workflows/deploy.yml",
    );
    expect(result.output).toContain("github-actions manager skipped .github/workflows/deploy.yml");
  });

  test("passes when the only files Renovate skipped hold nothing for it to update", () => {
    const tree = {
      ...files,
      "packages/empty/package.json": JSON.stringify({ name: "empty" }),
      ".github/workflows/hello.yml":
        "jobs:\n  hello:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
    };
    expect(check({ tree })).toEqual({ status: 0, output: "", unlisted: null });
  });

  test("passes for a project in a subfolder of its repo, whose report names files from the repo root", () => {
    const inFolder = Object.fromEntries(
      Object.entries(found).map(([manager, list]) => [
        manager,
        list.map((f) => ({ ...f, packageFile: `site/${f.packageFile}` })),
      ]),
    );
    inFolder.bun.push({ packageFile: "package.json", deps: [] });
    expect(check({ folder: "site", packageFiles: inFolder })).toEqual({
      status: 0,
      output: "",
      unlisted: null,
    });
  });

  test("fails, naming the path, when the report file is missing", () => {
    const result = check({ reportText: null });
    expect(result.status).toBe(1);
    expect(result.output).toContain("renovate-report.json");
  });

  test("fails with its own message when the report is not an object", () => {
    const result = check({ reportText: "null" });
    expect(result.status).toBe(1);
    expect(result.output).toContain("has no packageFiles; its shape changed.");
    expect(result.output).not.toContain("TypeError");
  });

  test("passes over a file the report lists with no dependencies", () => {
    const regex = [...found.regex, { packageFile: "tools.toml" }];
    expect(check({ packageFiles: { ...found, regex } })).toEqual({
      status: 0,
      output: "",
      unlisted: null,
    });
  });

  test("passes when Renovate leaves out a package.json with an empty dependency list", () => {
    const tree = { ...files, "packages/empty/package.json": JSON.stringify({ dependencies: {} }) };
    expect(check({ tree })).toEqual({ status: 0, output: "", unlisted: null });
  });
});

// The regex rules in renovate.json, applied to the repo's own files, find exactly the places in renovate-pins.json, so a change that moves a line or adds a rule fails here before a Renovate run.
test("renovate-pins.json lists every place the regex rules in renovate.json match", () => {
  const root = join(import.meta.dirname, "../..");
  const { customManagers } = JSON.parse(readFileSync(join(root, "renovate.json"), "utf8"));
  const tracked = spawnSync("git", ["ls-files"], { cwd: root, encoding: "utf8" })
    .stdout.split("\n")
    .filter(Boolean);
  const matched = [];
  for (const rule of customManagers.filter((m) => m.customType === "regex")) {
    const patterns = rule.managerFilePatterns.map((p) => new RegExp(p.slice(1, -1)));
    for (const file of tracked.filter((f) => patterns.some((p) => p.test(f)))) {
      const content = readFileSync(join(root, file), "utf8");
      for (const s of rule.matchStrings) {
        for (const match of content.matchAll(new RegExp(s, "g"))) {
          matched.push(`${match.groups.depName ?? rule.depNameTemplate} in ${file}`);
        }
      }
    }
  }
  const listed = JSON.parse(
    readFileSync(join(root, "maintenance/updates/renovate-pins.json"), "utf8"),
  );
  expect(matched.sort()).toEqual(listed.map((p) => `${p.depName} in ${p.file}`).sort());
});
