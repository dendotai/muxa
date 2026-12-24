import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { pinsToAdd, prBody, prCreateArgs } from "./open-pins-pr.mjs";

const widget = { file: "deps/Package.resolved", depName: "acme/widget" };
const gadget = { file: "deps/project.pbxproj", depName: "acme/gadget" };

describe("pinsToAdd", () => {
  test("adds every pin the list lacks", () => {
    expect(pinsToAdd([widget, gadget], [])).toEqual([widget, gadget]);
  });

  test("skips a pin the open PR's list already holds", () => {
    expect(pinsToAdd([widget, gadget], [widget])).toEqual([gadget]);
  });

  test("adds nothing when the list holds every pin", () => {
    expect(pinsToAdd([widget], [gadget, widget])).toEqual([]);
  });

  test("adds a pin the report names twice only once", () => {
    expect(pinsToAdd([widget, widget], [])).toEqual([widget]);
  });
});

describe("prBody", () => {
  test("lists each pin the PR adds", () => {
    expect(prBody([widget, gadget])).toContain(
      "- `acme/widget` in `deps/Package.resolved`\n- `acme/gadget` in `deps/project.pbxproj`",
    );
  });
});

describe("prCreateArgs", () => {
  const pr = {
    repo: "acme/acme-com",
    base: "dev",
    branch: "renovate-pins/add-missing-1-1",
    title: "t",
    body: "b",
  };
  afterEach(() => {
    delete process.env.WORKFLOW_DEFAULT_ASSIGNEE;
  });

  test("assigns the PR to the login in WORKFLOW_DEFAULT_ASSIGNEE", () => {
    process.env.WORKFLOW_DEFAULT_ASSIGNEE = "ada";
    expect(prCreateArgs(pr)).toEqual([
      "pr",
      "create",
      "--repo",
      "acme/acme-com",
      "--base",
      "dev",
      "--head",
      "renovate-pins/add-missing-1-1",
      "--title",
      "t",
      "--body",
      "b",
      "--assignee",
      "ada",
    ]);
  });

  test("opens the PR with no assignee when the variable is empty", () => {
    process.env.WORKFLOW_DEFAULT_ASSIGNEE = "";
    expect(prCreateArgs(pr)).not.toContain("--assignee");
  });
});

// A stand-in for `gh`: it answers each read from a file, logs each call, keeps the commit it receives, and fails the call that FAKE_GH_FAILS names.
const fakeGh = `#!/usr/bin/env bun
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const dir = process.env.FAKE_GH_DIR;
const call = args.join(" ");
appendFileSync(dir + "/calls.log", JSON.stringify(call) + "\\n");
if (process.env.FAKE_GH_FAILS && call.startsWith(process.env.FAKE_GH_FAILS)) process.exit(1);
if (call.startsWith("pr list")) console.log(readFileSync(dir + "/prs.json", "utf8"));
else if (call.includes("/contents/")) console.log(btoa(readFileSync(dir + "/pr-list.json", "utf8")));
else if (call.startsWith("api graphql")) writeFileSync(dir + "/commit.json", await Bun.stdin.text());
else if (call.startsWith("pr create")) console.log("https://github.com/acme/acme-com/pull/9");
`;

const openPr = {
  number: 5,
  url: "https://github.com/acme/acme-com/pull/5",
  headRefName: "renovate-pins/add-missing-3-1",
  headRefOid: "def456",
};
const unrelatedPr = { ...openPr, number: 4, headRefName: "feature/renovate-pins" };

// The project sits in a subfolder of its repo, whose files the API names from the repo root.
function run({ unlisted, list = [], prs = [unrelatedPr], prList = [], fails = "" }) {
  const repo = mkdtempSync(join(tmpdir(), "open-pins-pr-test-"));
  spawnSync("git", ["init", "-q"], { cwd: repo });
  const project = join(repo, "site");
  mkdirSync(join(project, "maintenance/updates"), { recursive: true });
  mkdirSync(join(repo, "bin"));
  const json = (path, value) => writeFileSync(join(repo, path), JSON.stringify(value));
  json("site/maintenance/updates/renovate-pins.json", list);
  json("site/unlisted-pins.json", unlisted);
  json("prs.json", prs);
  json("pr-list.json", prList);
  writeFileSync(join(repo, "bin/gh"), fakeGh);
  chmodSync(join(repo, "bin/gh"), 0o755);
  const { status, stdout } = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "open-pins-pr.mjs"), "unlisted-pins.json"],
    {
      cwd: project,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${join(repo, "bin")}:${process.env.PATH}`,
        FAKE_GH_DIR: repo,
        FAKE_GH_FAILS: fails,
        GITHUB_REPOSITORY: "acme/acme-com",
        GITHUB_REF_NAME: "dev",
        GITHUB_SHA: "abc123",
        GITHUB_RUN_ID: "7",
        GITHUB_RUN_ATTEMPT: "1",
      },
    },
  );
  const calls = readFileSync(join(repo, "calls.log"), "utf8").trim().split("\n").map(JSON.parse);
  const commitPath = join(repo, "commit.json");
  const input = existsSync(commitPath)
    ? JSON.parse(readFileSync(commitPath, "utf8")).variables.input
    : undefined;
  const [file] = input?.fileChanges.additions ?? [];
  return {
    status,
    stdout,
    // Every call that changes something on GitHub; a PR's text is its title and body.
    writes: calls.filter((call) => !call.startsWith("pr list") && !call.includes("/contents/")),
    commit: input && {
      branch: input.branch.branchName,
      onto: input.expectedHeadOid,
      path: file.path,
      list: JSON.parse(Buffer.from(file.contents, "base64").toString("utf8")),
    },
  };
}

describe("open-pins-pr", () => {
  const branch = "renovate-pins/add-missing-7-1";
  const path = "site/maintenance/updates/renovate-pins.json";

  test("opens a PR from a new branch whose commit adds the pins to the list, and prints its URL", () => {
    const result = run({ unlisted: [gadget], list: [widget] });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("https://github.com/acme/acme-com/pull/9\n");
    expect(result.commit).toEqual({ branch, onto: "abc123", path, list: [widget, gadget] });
    expect(result.writes).toEqual([
      `api -X POST repos/acme/acme-com/git/refs -f ref=refs/heads/${branch} -f sha=abc123`,
      "api graphql --input -",
      expect.stringContaining(`pr create --repo acme/acme-com --base dev --head ${branch}`),
    ]);
    expect(result.writes[2]).toContain("acme/gadget");
    expect(result.writes[2]).not.toContain("acme/widget");
  });

  test("adds the pins to the PR that is open, and names every pin of that PR in its body", () => {
    const result = run({ unlisted: [gadget], prs: [unrelatedPr, openPr], prList: [widget] });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`${openPr.url}\n`);
    expect(result.commit).toEqual({
      branch: openPr.headRefName,
      onto: openPr.headRefOid,
      path,
      list: [widget, gadget],
    });
    expect(result.writes).toEqual([
      "api graphql --input -",
      expect.stringContaining("pr edit 5 --repo acme/acme-com --body"),
    ]);
    expect(result.writes[1]).toMatch(/acme\/widget[\s\S]*acme\/gadget/);
  });

  test("changes nothing when the open PR already adds every pin", () => {
    const result = run({ unlisted: [widget], prs: [openPr], prList: [widget] });
    expect(result).toMatchObject({ status: 0, stdout: "", writes: [] });
  });

  test("fails, and deletes the new branch, when the PR cannot be opened", () => {
    const result = run({ unlisted: [widget], fails: "pr create" });
    expect(result.status).toBe(1);
    expect(result.writes.at(-1)).toBe(`api -X DELETE repos/acme/acme-com/git/refs/heads/${branch}`);
  });

  test("fails, and keeps the branch of the open PR, when the commit fails", () => {
    const result = run({ unlisted: [widget], prs: [openPr], fails: "api graphql" });
    expect(result.status).toBe(1);
    expect(result.writes).toEqual(["api graphql --input -"]);
  });
});
