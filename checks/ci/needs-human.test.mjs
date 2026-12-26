import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

// A fake `gh` that logs each call and answers `gh pr view` with the comments in FAKE_GH_COMMENTS.
const fakeGh = `#!/usr/bin/env bun
import { appendFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(args) + "\\n");
if (args[1] === "view") console.log(process.env.FAKE_GH_COMMENTS);
`;

function label({ reasons, comments = "" }) {
  const dir = mkdtempSync(join(tmpdir(), "needs-human-test-"));
  if (reasons) mkdirSync(join(dir, "reasons"));
  for (const [file, text] of Object.entries(reasons ?? {}))
    writeFileSync(join(dir, "reasons", file), text);
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin/gh"), fakeGh);
  chmodSync(join(dir, "bin/gh"), 0o755);
  const run = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "needs-human.mjs"), join(dir, "reasons")],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${join(dir, "bin")}:${process.env.PATH}`,
        PR: "42",
        FAKE_GH_LOG: join(dir, "gh.log"),
        FAKE_GH_COMMENTS: comments,
      },
    },
  );
  const calls = existsSync(join(dir, "gh.log"))
    ? readFileSync(join(dir, "gh.log"), "utf8").trim().split("\n").map(JSON.parse)
    : [];
  rmSync(dir, { recursive: true });
  return { status: run.status, output: run.stdout + run.stderr, calls };
}

describe("checks/ci/needs-human.mjs", () => {
  test("calls no gh when no check wrote a reason, or only an empty one", () => {
    const nothing = { status: 0, output: "", calls: [] };
    expect(label({ reasons: { "patches.md": "" } })).toEqual(nothing);
    // No check made the folder.
    expect(label({})).toEqual(nothing);
  });

  test("labels the PR needs-human and comments every reason in one comment", () => {
    const result = label({
      reasons: { "patches.md": "Patch note\n", "shadcn.md": "Merge note\n" },
    });
    expect(result.status).toBe(0);
    expect(result.calls).toEqual([
      ["pr", "edit", "42", "--add-label", "needs-human"],
      ["pr", "view", "42", "--json", "comments", "--jq", ".comments[].body"],
      ["pr", "comment", "42", "--body", "Patch note\n\nMerge note"],
    ]);
  });

  test("adds no second comment when the PR already has one with the same reasons", () => {
    const result = label({ reasons: { "patches.md": "Patch note" }, comments: "Patch note" });
    expect(result.calls.map((args) => args[1])).toEqual(["edit", "view"]);
  });
});

test("no workflow asks for a decision on a release PR, whose changes were decided in their own PRs", () => {
  const workflows = join(import.meta.dirname, "../../.github/workflows");
  const asking = readdirSync(workflows)
    .flatMap((file) => Object.values(parse(readFileSync(join(workflows, file), "utf8")).jobs))
    .flatMap(({ steps }) => steps ?? [])
    .filter(({ run }) => run?.includes("needs-human.mjs"));
  for (const step of asking) expect(step.if).toContain("github.base_ref != 'main' && ");
});
