import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

// A fake `gh` that logs each call and answers from FAKE_GH: the runs of each workflow file, the jobs of each run, and the open issues. A workflow with no entry in `runs` is one GitHub does not know.
const fakeGh = `#!/usr/bin/env bun
import { appendFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(args) + "\\n");
const { runs, issues, error } = JSON.parse(process.env.FAKE_GH);
if (args[0] === "issue" && args[1] === "list") console.log(JSON.stringify(issues));
if (args[0] === "api") {
  const [, file, event] = args[1].match(/workflows\\/([^/]+)\\/runs\\?.*event=(\\w+)/) ?? [];
  if (error || (file && !runs[file])) {
    console.error("gh: " + (error ?? "Not Found (HTTP 404)"));
    process.exit(1);
  }
  // As long as GitHub's answer for 100 runs.
  if (file) console.log(JSON.stringify({ workflow_runs: runs[file].filter((r) => r.event === event), rest: "x".repeat(2_000_000) }));
  else {
    const id = Number(args[1].match(/runs\\/(\\d+)\\/jobs/)[1]);
    console.log(JSON.stringify({ jobs: Object.values(runs).flat().find((r) => r.id === id).jobs }));
  }
}
`;

let lastId = 0;
// `jobs` maps each job to its result; the run's own result follows from them, as on GitHub.
const run = (hoursAgo, jobs, { event = "push", conclusion } = {}) => {
  const results = Object.values(jobs);
  const id = ++lastId;
  return {
    id,
    event,
    conclusion: conclusion ?? (results.includes("failure") ? "failure" : "success"),
    created_at: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
    html_url: `https://github.com/acme/app/actions/runs/${id}`,
    jobs: Object.entries(jobs).map(([name, result]) => ({ name, conclusion: result })),
  };
};
const failure = "failure";
const success = "success";
const skipped = "skipped";

const E2E = "name: e2e\non:\n  pull_request:\n  push:\n    branches: [dev]\n";
const E2E_ISSUE = { number: 7, title: "Fix: e2e on dev is red" };

function report({ workflows = { "e2e.yml": E2E }, runs = {}, issues = [], assignee = "", error }) {
  const dir = mkdtempSync(join(tmpdir(), "report-red-workflows-test-"));
  const repo = join(dir, "repo");
  mkdirSync(join(repo, ".github/workflows"), { recursive: true });
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin/gh"), fakeGh);
  chmodSync(join(dir, "bin/gh"), 0o755);
  for (const [file, text] of Object.entries(workflows))
    writeFileSync(join(repo, ".github/workflows", file), text);
  // A git hook exports `GIT_DIR`, and git would then read this repo.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
  spawnSync("git", ["init", "-q", repo], { env });
  const { status, stderr } = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "report-red-workflows.mjs")],
    {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...env,
        PATH: `${join(dir, "bin")}:${process.env.PATH}`,
        REPO: "acme/app",
        WORKFLOW_DEFAULT_ASSIGNEE: assignee,
        FAKE_GH_LOG: join(dir, "gh.log"),
        FAKE_GH: JSON.stringify({ runs, issues, error }),
      },
    },
  );
  const calls = existsSync(join(dir, "gh.log"))
    ? readFileSync(join(dir, "gh.log"), "utf8").trim().split("\n").map(JSON.parse)
    : [];
  rmSync(dir, { recursive: true });
  const after = (call, flag) => call[call.indexOf(flag) + 1];
  const issueCalls = (action) => calls.filter((c) => c[0] === "issue" && c[1] === action);
  return {
    status,
    stderr,
    read: new Set(calls.flatMap((c) => c[1].match(/workflows\/([^/]+)\/runs/)?.[1] ?? [])),
    opened: issueCalls("create").map((call) => ({
      title: after(call, "--title"),
      body: after(call, "--body"),
      call,
    })),
    closed: issueCalls("close").map((call) => call[2]),
  };
}

const nothing = { status: 0, opened: [], closed: [] };

describe("which workflows it reads", () => {
  test("each one that runs on a schedule or on a push to dev", () => {
    const on = (text) => `on:\n  ${text}\njobs: {}\n`;
    const { status, read } = report({
      workflows: {
        "any-push.yml": "on: push\n",
        "list.yml": "on: [push, pull_request]\n",
        "main-and-dev.yml": on("push:\n    branches: [main, dev]"),
        "glob.yml": on("push:\n    branches: ['**', '!main']"),
        "timer.yml": on("schedule:\n    - cron: '0 0 * * *'"),
        "paths.yml": on("push:\n    paths: ['a/**']"),
        "not-main.yml": on("push:\n    branches-ignore: [main]"),
        "no-pr.yml": "on: pull_request\n",
        "main.yml": on("push:\n    branches: [main]"),
        "never-dev.yml": on("push:\n    branches: ['**', '!dev']"),
        "ignores-dev.yml": on("push:\n    branches-ignore: [dev]"),
        "tags.yml": on("push:\n    tags: ['v*']"),
        "notes.txt": "on: push\n",
      },
    });
    expect(status).toBe(0);
    expect([...read].sort()).toEqual([
      "any-push.yml",
      "glob.yml",
      "list.yml",
      "main-and-dev.yml",
      "not-main.yml",
      "paths.yml",
      "timer.yml",
    ]);
  });

  test("one that has never run is no fault, and any other error of GitHub's is", () => {
    expect(report({})).toMatchObject(nothing);
    const { status, stderr } = report({ error: "Server Error (HTTP 502)" });
    expect(status).not.toBe(0);
    expect(stderr).toContain("HTTP 502");
  });
});

describe("opening an issue", () => {
  test("names each red job with the first run of its unbroken row of red runs", () => {
    const first = run(30, { api: failure, web: success });
    const second = run(20, { api: failure, web: failure });
    const { opened } = report({
      runs: {
        "e2e.yml": [
          run(2, { api: failure, web: failure }),
          second,
          first,
          run(40, { api: success, web: success }),
          run(50, { api: failure, web: failure }),
        ],
      },
      assignee: "ada",
    });
    expect(opened).toHaveLength(1);
    expect(opened[0].title).toBe("Fix: e2e on dev is red");
    expect(opened[0].body).toContain(`- \`api\`, first in ${first.html_url}\n`);
    expect(opened[0].body).toContain(`- \`web\`, first in ${second.html_url}\n`);
    expect(opened[0].call.join(" ")).toContain("--label bug --assignee ada");
  });

  test("a green run that skipped the red job does not hide it", () => {
    const schedule = { event: "schedule" };
    const { opened } = report({
      workflows: { "backup.yml": "on:\n  schedule:\n    - cron: '0 0 * * 1'\n" },
      runs: {
        "backup.yml": [
          run(5, { restore: skipped, age: success }, schedule),
          run(48, { restore: failure, age: skipped }, schedule),
        ],
      },
    });
    expect(opened.map(({ title }) => title)).toEqual(["Fix: backup.yml on dev is red"]);
    expect(opened[0].body).toContain("- `restore`,");
    expect(opened[0].call).not.toContain("--assignee");
  });

  test("a run that GitHub could not start is red", () => {
    const { opened } = report({
      runs: { "e2e.yml": [run(30, {}, { conclusion: "startup_failure" })] },
    });
    expect(opened).toHaveLength(1);
  });

  test("not in the first day, not twice, and not for a run by hand", () => {
    const young = [run(5, { api: failure }), run(30, { api: success })];
    expect(report({ runs: { "e2e.yml": young } })).toMatchObject(nothing);
    const old = [run(30, { api: failure })];
    expect(report({ runs: { "e2e.yml": old }, issues: [E2E_ISSUE] })).toMatchObject(nothing);
    const byHand = [run(30, { api: failure }, { event: "workflow_dispatch" })];
    expect(report({ runs: { "e2e.yml": byHand } })).toMatchObject(nothing);
  });

  test("cancelled and skipped runs are neither red nor green", () => {
    const { opened } = report({
      runs: {
        "e2e.yml": [
          run(1, { api: "cancelled" }, { conclusion: "cancelled" }),
          run(2, { api: skipped }, { conclusion: skipped }),
          run(30, { api: failure }),
        ],
      },
    });
    expect(opened).toHaveLength(1);
  });

  test("not for a job that the workflow no longer has", () => {
    const runs = { "e2e.yml": [run(5, { api: success }), run(30, { old: failure })] };
    expect(report({ runs })).toMatchObject(nothing);
  });
});

describe("closing the issue", () => {
  const closedAfter = (...runs) =>
    report({ runs: { "e2e.yml": runs }, issues: [E2E_ISSUE] }).closed;

  test("when every job passed again, in a run by hand too", () => {
    const red = run(30, { api: failure, web: failure });
    expect(closedAfter(run(2, { api: success, web: success }), red)).toEqual(["7"]);
    const byHand = run(2, { api: success, web: success }, { event: "workflow_dispatch" });
    expect(closedAfter(byHand, red)).toEqual(["7"]);
    // Two runs, each with one of the jobs green.
    expect(closedAfter(run(1, { api: success, web: skipped }), byHand, red)).toEqual(["7"]);
  });

  test("not while one job is red, and not with no run left to read", () => {
    const red = run(30, { api: failure, web: failure });
    expect(closedAfter(run(2, { api: success, web: failure }), red)).toEqual([]);
    expect(closedAfter()).toEqual([]);
  });
});
