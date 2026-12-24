import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { buildManifests } from "./build-dependency-snapshot.mjs";

const lock = JSON.stringify({
  lockfileVersion: 1,
  workspaces: { "": { name: "acme" } },
  packages: {
    "@acme/web": ["@acme/web@workspace:apps/web"],
    "@types/node": ["@types/node@24.1.0", "", {}, "sha512-x"],
    typescript: ["typescript@5.9.3", "", {}, "sha512-y"],
  },
});

const build = (packageFiles, locks = {}) => buildManifests(packageFiles, (path) => locks[path]);

describe("buildManifests", () => {
  test("sends an npm pin and every registry package of the bun.lock beside it, scoped names with %40", () => {
    const { manifests, unknown } = build(
      {
        bun: [
          {
            packageFile: "package.json",
            deps: [
              {
                depName: "typescript",
                packageName: "typescript",
                datasource: "npm",
                currentValue: "5.9.3",
              },
            ],
          },
        ],
      },
      { "bun.lock": lock },
    );
    expect(unknown).toEqual([]);
    expect(manifests["package.json"].resolved).toEqual({
      "pkg:npm/typescript@5.9.3": {
        package_url: "pkg:npm/typescript@5.9.3",
        relationship: "direct",
        scope: "development",
      },
      "pkg:npm/%40types/node@24.1.0": {
        package_url: "pkg:npm/%40types/node@24.1.0",
        relationship: "indirect",
        scope: "development",
      },
    });
  });

  test("reads the bun.lock in the package file's own folder", () => {
    const { manifests } = build(
      { bun: [{ packageFile: "site/.github/package.json", deps: [] }] },
      { "site/.github/bun.lock": lock },
    );
    expect(Object.keys(manifests["site/.github/package.json"].resolved)).toContain(
      "pkg:npm/typescript@5.9.3",
    );
  });

  test("sends an action at the version in its comment", () => {
    const { manifests } = build({
      "github-actions": [
        {
          packageFile: ".github/workflows/test.yml",
          deps: [
            {
              depName: "actions/checkout",
              packageName: "actions/checkout",
              datasource: "github-tags",
              depType: "action",
              currentValue: "v6.1.0",
            },
          ],
        },
      ],
    });
    expect(Object.values(manifests[".github/workflows/test.yml"].resolved)).toEqual([
      {
        package_url: "pkg:githubactions/actions/checkout@6.1.0",
        relationship: "direct",
        scope: "development",
      },
    ]);
  });

  test("leaves out the pins GitHub keeps no advisories for, a pin whose version another file sets, and a workspace package", () => {
    const { manifests, unknown } = build({
      "github-actions": [
        {
          packageFile: ".github/workflows/test.yml",
          deps: [
            {
              depName: "ubuntu",
              datasource: "github-runners",
              depType: "github-runner",
              currentValue: "26.04",
            },
            {
              depName: "node",
              packageName: "actions/node-versions",
              datasource: "github-releases",
              depType: "uses-with",
              skipReason: "unspecified-version",
            },
            {
              depName: "wrangler",
              datasource: "npm",
              depType: "uses-with",
              skipReason: "unspecified-version",
            },
            {
              depName: "ghcr.io/renovatebot/renovate",
              datasource: "docker",
              currentValue: "44.165.3",
            },
          ],
        },
      ],
      bun: [
        {
          packageFile: "apps/web/package.json",
          deps: [
            {
              depName: "@acme/api",
              currentValue: "workspace:*",
              skipReason: "unspecified-version",
            },
          ],
        },
      ],
      nodenv: [
        {
          packageFile: ".node-version",
          deps: [{ depName: "node", datasource: "node-version", currentValue: "22.23.3" }],
        },
      ],
      regex: [
        {
          packageFile: ".github/workflows/lint.yml",
          deps: [{ depName: "ubuntu", datasource: "github-runners", currentValue: "26.04" }],
        },
      ],
    });
    expect(unknown).toEqual([]);
    expect(manifests).toEqual({});
  });

  test("sends lychee as a Rust crate", () => {
    const { manifests, unknown } = build({
      regex: [
        {
          packageFile: ".github/workflows/e2e.yml",
          deps: [
            {
              depName: "lycheeverse/lychee",
              datasource: "github-releases",
              currentValue: "0.24.2",
            },
          ],
        },
      ],
    });
    expect(unknown).toEqual([]);
    expect(Object.keys(manifests[".github/workflows/e2e.yml"].resolved)).toEqual([
      "pkg:cargo/lychee@0.24.2",
    ]);
  });

  test("names a pin it has no package URL for, so the job fails instead of dropping it", () => {
    const { unknown } = build({
      regex: [
        {
          packageFile: "versions.txt",
          deps: [
            { depName: "acme/tool", datasource: "github-releases", currentValue: "1.0.0" },
            { depName: "acme/other", datasource: "github-releases" },
          ],
        },
      ],
    });
    expect(unknown).toEqual([
      "acme/tool (github-releases, 1.0.0) in versions.txt",
      "acme/other (github-releases, no version) in versions.txt",
    ]);
  });

  test("keeps the pins of both managers when two of them read one file", () => {
    const packageFile = ".github/workflows/deploy.yml";
    const action = {
      depName: "actions/checkout",
      datasource: "github-tags",
      depType: "action",
      currentValue: "v6.1.0",
    };
    const { manifests } = build({
      "github-actions": [{ packageFile, deps: [action] }],
      regex: [
        {
          packageFile,
          deps: [{ depName: "semantic-release", datasource: "npm", currentValue: "25.0.9" }],
        },
      ],
    });
    expect(Object.keys(manifests[packageFile].resolved)).toEqual([
      "pkg:githubactions/actions/checkout@6.1.0",
      "pkg:npm/semantic-release@25.0.9",
    ]);
  });

  test("names a bun.lock entry that is not a registry version", () => {
    const gitLock = JSON.stringify({ packages: { left: ["left@github:acme/left#abc123", {}] } });
    expect(() =>
      build({ bun: [{ packageFile: "package.json", deps: [] }] }, { "bun.lock": gitLock }),
    ).toThrow("left@github:acme/left#abc123");
  });
});

describe("build-dependency-snapshot", () => {
  // The project sits in a subfolder of its repo, and the report names each file from the repo root.
  function snapshot(deps, lockText = lock) {
    const repo = mkdtempSync(join(tmpdir(), "build-dependency-snapshot-test-"));
    const project = join(repo, "site");
    mkdirSync(project);
    spawnSync("git", ["init", "-q"], { cwd: repo });
    writeFileSync(join(project, "bun.lock"), lockText);
    const packageFiles = {
      bun: [
        { packageFile: "site/package.json", deps },
        { packageFile: "package.json", deps: [] },
      ],
    };
    writeFileSync(
      join(project, "report.json"),
      JSON.stringify({ repositories: { "acme/acme-com": { packageFiles } } }),
    );
    return spawnSync(
      process.execPath,
      [join(import.meta.dirname, "build-dependency-snapshot.mjs"), "report.json"],
      {
        cwd: project,
        encoding: "utf8",
        env: {
          ...process.env,
          GITHUB_SHA: "abc123",
          GITHUB_REF: "refs/heads/dev",
          GITHUB_WORKFLOW: "dependency-submission",
          GITHUB_JOB: "submit",
          GITHUB_RUN_ID: "7",
          GITHUB_SERVER_URL: "https://github.com",
          GITHUB_REPOSITORY: "acme/acme-com",
        },
      },
    );
  }

  test("prints the snapshot GitHub's API takes, with the commit, the job and a link to the script", () => {
    const { status, stdout } = snapshot([
      { depName: "typescript", datasource: "npm", currentValue: "5.9.3" },
    ]);
    expect(status).toBe(0);
    const { scanned, manifests, ...rest } = JSON.parse(stdout);
    const script = "site/maintenance/updates/build-dependency-snapshot.mjs";
    expect(rest).toEqual({
      version: 0,
      sha: "abc123",
      ref: "refs/heads/dev",
      job: { correlator: "dependency-submission submit", id: "7" },
      detector: {
        name: script,
        version: "1",
        url: `https://github.com/acme/acme-com/blob/abc123/${script}`,
      },
    });
    expect(new Date(scanned).toISOString()).toBe(scanned);
    expect(Object.keys(manifests)).toEqual(["site/package.json"]);
    expect(Object.keys(manifests["site/package.json"].resolved)).toEqual([
      "pkg:npm/typescript@5.9.3",
      "pkg:npm/%40types/node@24.1.0",
    ]);
  });

  test("fails and prints no snapshot, so the graph keeps the last one, when it knows no package URL for a pin", () => {
    const result = snapshot([
      { depName: "acme/tool", datasource: "github-releases", currentValue: "1.0.0" },
    ]);
    expect(result).toMatchObject({ status: 1, stdout: "" });
    expect(result.stderr).toContain("acme/tool (github-releases, 1.0.0) in site/package.json");
  });

  test("fails, naming the entry and with no stack trace, when bun.lock holds a package from outside the registry", () => {
    const result = snapshot([], JSON.stringify({ packages: { left: ["left@github:acme/left"] } }));
    expect(result).toMatchObject({ status: 1, stdout: "" });
    expect(result.stderr).toMatch(/^bun\.lock holds left@github:acme\/left, [^\n]*\n$/);
  });
});
