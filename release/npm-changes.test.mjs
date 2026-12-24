import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { changesSincePreviousRelease } from "./npm-changes.mjs";

let repo;

afterEach(() => rmSync(repo, { recursive: true, force: true }));

function git(...args) {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8" });
}

// Each commit writes `files`; one with a `tag` is a release.
function repoWithCommits(commits) {
  repo = mkdtempSync(join(tmpdir(), "release-npm-"));
  git("init", "--quiet");
  commits.forEach(({ tag, files }, index) => {
    for (const file of files) {
      mkdirSync(dirname(join(repo, file)), { recursive: true });
      writeFileSync(join(repo, file), `${index}\n`);
    }
    git("add", ".");
    git(
      "-c",
      "user.name=test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--quiet",
      "-m",
      tag ?? "no release",
    );
    if (tag) git("tag", tag);
  });
}

const PACKAGE_FILE = "packages/muxa/src/index.ts";
const SITE_FILE = "apps/docs/index.mdx";
const first = { tag: "v1.0.0", files: [PACKAGE_FILE, "README.md", SITE_FILE] };

describe("changesSincePreviousRelease", () => {
  test("a release that changes only the docs site changes nothing npm ships", () => {
    repoWithCommits([
      first,
      { tag: "v1.0.1", files: [SITE_FILE, "apps/docs/README.md", "bun.lock"] },
    ]);

    expect(changesSincePreviousRelease({ cwd: repo, ref: "v1.0.1" })).toEqual({
      since: "v1.0.0",
      files: [],
      publishes: false,
    });
  });

  test("a release that changes the package lists its files", () => {
    repoWithCommits([first, { tag: "v1.1.0", files: [PACKAGE_FILE, SITE_FILE] }]);

    expect(changesSincePreviousRelease({ cwd: repo, ref: "v1.1.0" })).toEqual({
      since: "v1.0.0",
      files: [PACKAGE_FILE],
      publishes: true,
    });
  });

  test("the root README counts, because the package ships it", () => {
    repoWithCommits([first, { tag: "v1.0.1", files: ["README.md"] }]);

    expect(changesSincePreviousRelease({ cwd: repo, ref: "v1.0.1" }).files).toEqual(["README.md"]);
  });

  test("a package change in a merge with no release is listed at the next release", () => {
    repoWithCommits([first, { files: [PACKAGE_FILE] }, { tag: "v1.0.1", files: [SITE_FILE] }]);

    expect(changesSincePreviousRelease({ cwd: repo, ref: "v1.0.1" }).files).toEqual([PACKAGE_FILE]);
  });

  test("the previous release is the newest by version, not by name", () => {
    repoWithCommits([
      first,
      { tag: "v1.9.0", files: [PACKAGE_FILE] },
      { tag: "v1.10.0", files: [SITE_FILE] },
      { tag: "v1.10.1", files: [SITE_FILE] },
    ]);

    expect(changesSincePreviousRelease({ cwd: repo, ref: "v1.10.1" })).toEqual({
      since: "v1.10.0",
      files: [],
      publishes: false,
    });
  });

  test("a commit with no tag is compared with the newest release", () => {
    repoWithCommits([first, { files: [PACKAGE_FILE] }]);

    expect(changesSincePreviousRelease({ cwd: repo, ref: "HEAD" })).toEqual({
      since: "v1.0.0",
      files: [PACKAGE_FILE],
      publishes: true,
    });
  });

  test("a re-run of an older release compares with the release before it", () => {
    repoWithCommits([
      first,
      { tag: "v1.0.1", files: [PACKAGE_FILE] },
      { tag: "v1.0.2", files: [SITE_FILE] },
    ]);

    expect(changesSincePreviousRelease({ cwd: repo, ref: "v1.0.1" })).toEqual({
      since: "v1.0.0",
      files: [PACKAGE_FILE],
      publishes: true,
    });
  });

  test("the first release has nothing to compare with", () => {
    repoWithCommits([first]);

    expect(changesSincePreviousRelease({ cwd: repo, ref: "v1.0.0" })).toEqual({
      since: null,
      files: null,
      publishes: true,
    });
  });
});

describe("the program", () => {
  /** Its exit code, its output, and what it gives the next steps in GitHub Actions */
  function run(...args) {
    const outputFile = join(repo, ".git", "github-output");
    writeFileSync(outputFile, "");
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [join(import.meta.dirname, "npm-changes.mjs"), ...args],
      { cwd: repo, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: outputFile } },
    );
    return { status, text: stdout + stderr, output: readFileSync(outputFile, "utf8") };
  }

  test.each([
    [
      [first, { files: [PACKAGE_FILE] }],
      `A release publishes to npm: these files changed since v1.0.0:\n  ${PACKAGE_FILE}\n`,
      "publish=true\n",
    ],
    [
      [first, { files: [SITE_FILE] }],
      "A release publishes nothing to npm: no file of the package changed since v1.0.0.\n",
      "publish=false\n",
    ],
    [
      [{ files: [PACKAGE_FILE] }],
      "A release publishes to npm: it is the first release.\n",
      "publish=true\n",
    ],
  ])("says what a release publishes, also to the next step: %#", (commits, text, output) => {
    repoWithCommits(commits);
    expect(run("HEAD")).toEqual({ status: 0, text, output });
  });

  test("says nothing to a next step outside GitHub Actions", () => {
    repoWithCommits([first]);
    const { GITHUB_OUTPUT: _, ...env } = process.env;
    const { status } = spawnSync(
      process.execPath,
      [join(import.meta.dirname, "npm-changes.mjs"), "HEAD"],
      { cwd: repo, env },
    );
    expect(status).toBe(0);
  });

  test("stops with its usage when it gets no ref", () => {
    repoWithCommits([first]);
    expect(run()).toEqual({
      status: 2,
      text: "Usage: bun release/npm-changes.mjs <ref>\n",
      output: "",
    });
  });
});
