import { spawnSync } from "node:child_process";
import { describe, expect, test } from "vitest";

const lock = JSON.stringify({
  lockfileVersion: 1,
  workspaces: { "": { name: "acme" } },
  packages: {
    "@acme/web": ["@acme/web@workspace:apps/web"],
    "@types/node": ["@types/node@24.1.0", "", {}, "sha512-x"],
    typescript: ["typescript@5.9.3", "", {}, "sha512-y"],
  },
});

// `buildManifests` parses bun.lock with a Bun API, and Vitest runs on Node, so it runs in a Bun process.
function build(packageFiles, locks = {}) {
  const code = `import { buildManifests } from "./build-dependency-snapshot.mjs";
const { packageFiles, locks } = await Bun.stdin.json();
console.log(JSON.stringify(buildManifests(packageFiles, (path) => locks[path])));`;
  const run = spawnSync("bun", ["-e", code], {
    cwd: import.meta.dirname,
    input: JSON.stringify({ packageFiles, locks }),
    encoding: "utf8",
  });
  if (run.status !== 0) throw new Error(run.stderr);
  return JSON.parse(run.stdout);
}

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
          deps: [{ depName: "acme/tool", datasource: "github-releases", currentValue: "1.0.0" }],
        },
      ],
    });
    expect(unknown).toEqual(["acme/tool (github-releases, 1.0.0) in versions.txt"]);
  });

  test("names a bun.lock entry that is not a registry version", () => {
    const gitLock = JSON.stringify({ packages: { left: ["left@github:acme/left#abc123", {}] } });
    expect(() =>
      build({ bun: [{ packageFile: "package.json", deps: [] }] }, { "bun.lock": gitLock }),
    ).toThrow("left@github:acme/left#abc123");
  });
});
