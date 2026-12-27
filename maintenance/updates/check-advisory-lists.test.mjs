import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { writeProgram } from "../../checks/tests/programs.mjs";

const advisory = (id, severity, range, patched) => ({
  ghsa_id: id,
  html_url: `https://github.com/oven-sh/bun/security/advisories/${id}`,
  severity,
  summary: `Summary of ${id}`,
  vulnerabilities: [{ vulnerable_version_range: range, patched_versions: patched }],
});

const advisories = [
  advisory("GHSA-aaaa-aaaa-aaaa", "high", "< 1.4.4", "1.4.4"),
  advisory("GHSA-bbbb-bbbb-bbbb", "critical", ">= 1.3.14, < 1.4.5", "1.4.5"),
  advisory("GHSA-cccc-cccc-cccc", "high", ">= 1.0.0, < 1.2.0", "1.2.0"),
];

const report = (version) => ({
  repositories: {
    "acme/acme-com": {
      packageFiles: {
        bun: [
          {
            packageFile: "package.json",
            deps: [{ depName: "bun", depType: "packageManager", currentValue: version }],
          },
        ],
      },
    },
  },
});

// A stand-in for `gh`: it answers the advisory read and the issue search from files, and logs each call on one line.
const fakeGh = `#!/bin/sh
{ printf '%s' "$*" | tr '\\n' ' '; echo; } >> "$FAKE_GH_DIR/calls.log"
case "$1" in
  api) cat "$FAKE_GH_DIR/advisories.json" ;;
  issue) if [ "$2" = list ]; then cat "$FAKE_GH_DIR/existing.json"; else echo "https://github.com/acme/acme-com/issues/9"; fi ;;
esac
`;

function run({
  version = "1.4.3",
  lists = [{ depName: "bun", repo: "oven-sh/bun", source: "github" }],
  existing = [],
  published = advisories,
  assignee = "",
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), "check-advisory-lists-test-"));
  mkdirSync(join(dir, "maintenance/updates"), { recursive: true });
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "maintenance/updates/advisory-lists.json"), JSON.stringify(lists));
  writeFileSync(join(dir, "report.json"), JSON.stringify(report(version)));
  writeFileSync(join(dir, "advisories.json"), JSON.stringify([published]));
  writeFileSync(join(dir, "existing.json"), JSON.stringify(existing));
  writeFileSync(join(dir, "calls.log"), "");
  writeProgram(join(dir, "bin/gh"), fakeGh);
  const result = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "check-advisory-lists.mjs"), "report.json"],
    {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${join(dir, "bin")}:${process.env.PATH}`,
        FAKE_GH_DIR: dir,
        WORKFLOW_DEFAULT_ASSIGNEE: assignee,
      },
    },
  );
  const calls = readFileSync(join(dir, "calls.log"), "utf8").split("\n").filter(Boolean);
  rmSync(dir, { recursive: true });
  return { status: result.status, output: result.stdout + result.stderr, calls };
}

const creates = (calls) => calls.filter((c) => c.startsWith("issue create"));

describe("check-advisory-lists", () => {
  test("reads the list from the entry's repo and opens one issue per advisory that covers the pinned version, p0 when critical", () => {
    const { status, calls } = run();
    expect(status).toBe(0);
    expect(calls[0]).toBe("api --paginate --slurp repos/oven-sh/bun/security-advisories");
    const opened = creates(calls);
    expect(opened).toHaveLength(2);
    expect(opened[0]).toContain("bun 1.4.3 has advisory GHSA-aaaa-aaaa-aaaa");
    expect(opened[0]).toContain("--label p1");
    expect(opened[0]).toContain("Pinned: 1.4.3 in `package.json`");
    expect(opened[1]).toContain("GHSA-bbbb-bbbb-bbbb");
    expect(opened[1]).toContain("--label p0");
  });

  test("assigns each issue it opens to the login in WORKFLOW_DEFAULT_ASSIGNEE", () => {
    const opened = creates(run({ assignee: "ada" }).calls);
    expect(opened).toHaveLength(2);
    for (const call of opened) expect(call).toContain("--assignee ada");
  });

  test("opens each issue with no assignee when the variable is empty", () => {
    for (const call of creates(run().calls)) expect(call).not.toContain("--assignee");
  });

  test("opens nothing for a version past every advisory", () => {
    expect(creates(run({ version: "1.4.5" }).calls)).toEqual([]);
  });

  test.each([
    ["a range that is no version range", "1.4.3", "all versions"],
    ["a version with an equals sign", "=1.4.3", "< 1.4.4"],
  ])("opens an issue for %s, so no advisory is passed over in silence", (_, version, range) => {
    const published = [advisory("GHSA-ffff-ffff-ffff", "high", range, null)];
    expect(creates(run({ version, published }).calls)).toHaveLength(1);
  });

  test("opens no second issue for an advisory with an issue in any state", () => {
    expect(creates(run({ existing: [{ number: 3 }] }).calls)).toEqual([]);
  });

  test("reads the repo named by depName when the entry has no repo", () => {
    const { calls } = run({ lists: [{ depName: "bun", source: "github" }] });
    expect(calls[0]).toBe("api --paginate --slurp repos/bun/security-advisories");
  });

  test("fails, naming the dependency, when the report holds no version of it", () => {
    const result = run({ lists: [{ depName: "left-pad", source: "github" }] });
    expect(result.status).toBe(1);
    expect(result.output).toContain("left-pad");
  });

  test("says there is no release yet when an advisory names no fixed version", () => {
    const [opened] = creates(
      run({ published: [advisory("GHSA-dddd-dddd-dddd", "high", "< 2.0.0", null)] }).calls,
    );
    expect(opened).toContain("Fixed in: no release yet");
  });

  test("passes over an advisory that names no package", () => {
    const unnamed = {
      ...advisory("GHSA-eeee-eeee-eeee", "high", "< 2.0.0", null),
      vulnerabilities: null,
    };
    const { status, calls } = run({ published: [unnamed, advisories[0]] });
    expect(status).toBe(0);
    expect(creates(calls)).toEqual([expect.stringContaining("GHSA-aaaa-aaaa-aaaa")]);
  });

  test("fails, naming the source, when an entry names a list the script cannot read", () => {
    const result = run({ lists: [{ depName: "bun", source: "osv" }] });
    expect(result).toMatchObject({ status: 1, calls: [] });
    expect(result.output).toContain('source "osv" for bun');
  });

  test("passes with an empty list and calls nothing", () => {
    expect(run({ lists: [] })).toEqual({ status: 0, output: "", calls: [] });
  });
});
