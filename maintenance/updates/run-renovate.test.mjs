import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import { writeProgram } from "../../checks/tests/programs.mjs";
import { holdBack, listedVersions, packageRules, pairsThatDoNotFit } from "./run-renovate.mjs";

/** A bun.lock of one web app: `listed` holds each package it lists with its version, `peers` what each of them allows of the others. */
const lockOf = (listed, peers = {}) => ({
  workspaces: { "": { name: "acme-com" }, "apps/web": { name: "@acme/web", dependencies: listed } },
  packages: Object.fromEntries(
    Object.entries(listed).map(([name, version]) => [
      name,
      [`${name}@${version}`, "", { peerDependencies: peers[name] }, "sha512-x"],
    ]),
  ),
});

describe("pairsThatDoNotFit", () => {
  const adapter = { adapter: { auth: ">=1.7.25 <1.8.0" } };

  test("names a listed package whose range leaves out the version of another listed package", () => {
    const lock = lockOf({ auth: "1.8.0", adapter: "0.13.1" }, adapter);
    expect(pairsThatDoNotFit([lock])).toEqual([
      {
        asker: "adapter",
        askerVersion: "0.13.1",
        needs: "auth",
        range: ">=1.7.25 <1.8.0",
        version: "1.8.0",
      },
    ]);
  });

  test("names a prerelease of the version a range ends before", () => {
    const lock = lockOf({ auth: "1.8.0-beta.13", adapter: "0.13.1" }, adapter);
    expect(pairsThatDoNotFit([lock])).toHaveLength(1);
  });

  test("names nothing when every version fits, and passes over a package no package.json lists", () => {
    const fits = lockOf({ auth: "1.7.31", adapter: "0.13.1" }, adapter);
    const unlisted = lockOf({ adapter: "0.13.1" }, adapter);
    unlisted.packages.auth = ["auth@1.8.0", "", {}, "sha512-x"];
    expect(pairsThatDoNotFit([fits, unlisted])).toEqual([]);
  });

  test("compares with the copy of the workspace that lists both, and with the nearest one when another workspace lists the second", () => {
    const lock = lockOf({ auth: "1.8.0", adapter: "0.13.1" }, adapter);
    lock.workspaces["packages/api"] = { name: "@acme/api", dependencies: { auth: "1.7.31" } };
    lock.packages["@acme/web/auth"] = ["auth@1.7.31", "", {}, "sha512-x"];
    expect(pairsThatDoNotFit([lock])).toEqual([]);
    delete lock.workspaces["apps/web"].dependencies.auth;
    expect(pairsThatDoNotFit([lock])).toMatchObject([{ needs: "auth", version: "1.8.0" }]);
  });

  test("passes over the project's own packages, a package that is not installed, and a range that is no version range", () => {
    const lock = lockOf(
      { auth: "1.8.0", adapter: "0.13.1", gone: "1.0.0", other: "1.0.0" },
      {
        adapter: { "@acme/lib": "^1.0.0", auth: "workspace:*", gone: "^2.0.0" },
      },
    );
    lock.workspaces["apps/web"].dependencies["@acme/lib"] = "workspace:*";
    lock.packages["@acme/lib"] = ["@acme/lib@workspace:packages/lib"];
    delete lock.packages.gone;
    expect(pairsThatDoNotFit([lock])).toEqual([]);
    expect([...listedVersions([lock]).keys()]).toEqual(["auth", "adapter", "other"]);
  });
});

test("listedVersions names each version of a package that two workspaces hold", () => {
  const lock = lockOf({ zod: "4.1.0" });
  lock.workspaces["packages/api"] = { name: "@acme/api", devDependencies: { zod: "3.0.0" } };
  lock.packages["@acme/api/zod"] = ["zod@3.0.0", "", {}, "sha512-x"];
  expect(listedVersions([lock])).toEqual(new Map([["zod", ["4.1.0", "3.0.0"]]]));
});

describe("holdBack", () => {
  const base = new Map([
    ["auth", ["1.7.30"]],
    ["adapter", ["0.13.0"]],
    ["passkey", ["1.7.30"]],
  ]);
  const pair = (asker, askerVersion, range, version = "1.8.0") => ({
    asker,
    askerVersion,
    needs: "auth",
    range,
    version,
  });
  const rulesAfter = (...pairs) => {
    const holds = new Map();
    for (const one of pairs) holdBack(holds, one, base);
    return Object.fromEntries(
      packageRules(holds).map((r) => [r.matchPackageNames[0], r.allowedVersions]),
    );
  };

  test("allows the range of the package that asks", () => {
    expect(rulesAfter(pair("adapter", "0.13.0", "^1.7.25"))).toEqual({ auth: ">=1.7.25 <2.0.0-0" });
  });

  test("allows only what every package that asks allows", () => {
    expect(
      rulesAfter(
        pair("adapter", "0.13.0", "^1.7.25 || ^3.0.0"),
        pair("passkey", "1.7.30", "<1.7.40"),
      ),
    ).toEqual({ auth: ">=1.7.25 <2.0.0-0 <1.7.40 || >=3.0.0 <4.0.0-0 <1.7.40" });
  });

  test("allows every full release for a package that takes any version", () => {
    expect(rulesAfter(pair("adapter", "0.13.0", "*", "1.8.0-beta.1"))).toEqual({ auth: "*" });
  });

  test("takes the new range of a package that moved", () => {
    expect(
      rulesAfter(pair("adapter", "0.13.1", "<1.7.0"), pair("adapter", "0.13.2", "<1.6.0")),
    ).toEqual({ auth: "<1.6.0" });
  });

  test("keeps the package that asks on its version of the base branch when the range did not help", () => {
    const again = pair("adapter", "0.14.0", ">=2.0.0");
    expect(rulesAfter(again, again)).toEqual({ adapter: "0.13.0" });
  });

  test("keeps the later package that asks on its version when no version of the other fits both", () => {
    expect(
      rulesAfter(pair("adapter", "0.13.0", "<1.8.0"), pair("passkey", "1.8.0", ">=1.8.0")),
    ).toEqual({ auth: "<1.8.0", passkey: "1.7.30" });
  });

  test("keeps a package on its version when the range did not help and the package that asks did not move", () => {
    const again = pair("adapter", "0.13.0", "<1.8.0");
    expect(rulesAfter(again, again)).toEqual({ auth: "1.7.30" });
    const added = { ...again, needs: "new-package", version: "3.0.0" };
    expect(rulesAfter(added, added)).toEqual({ "new-package": "3.0.0" });
  });

  test("keeps the other package on its version when the package that asks is new in the PR and the range did not help", () => {
    const again = pair("new-adapter", "1.0.0", "<1.8.0");
    expect(rulesAfter(again, again)).toEqual({ auth: "1.7.30" });
  });

  test("asks nothing of the others for a package that stays on its version", () => {
    const passkey = pair("passkey", "1.8.0", ">=1.8.0");
    const other = { ...passkey, needs: "adapter", range: ">=0.14.0", version: "0.13.0" };
    expect(rulesAfter(pair("adapter", "0.13.0", "<1.8.0"), passkey, other)).toEqual({
      auth: "<1.8.0",
      passkey: "1.7.30",
    });
  });

  test("keeps a package that is held to a range and asks for a version no one has", () => {
    const range = { ...pair("passkey", "1.7.30", "<0.14.0"), needs: "adapter", version: "0.14.0" };
    const asks = pair("adapter", "0.13.5", ">=2.0.0");
    expect(rulesAfter(range, asks, asks)).toEqual({ adapter: "0.13.0" });
  });
});

// A stand-in for Renovate: run `n` writes the report of `runs[n]`, or exits with its `exit`, and logs what the script asked for.
const fakeRenovate = `#!/usr/bin/env bun
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const { FAKE_DIR: dir, RENOVATE_REPORT_PATH, RENOVATE_PACKAGE_RULES, RENOVATE_CHECKED_BRANCHES } = process.env;
appendFileSync(dir + "/renovate.log", JSON.stringify({ rules: RENOVATE_PACKAGE_RULES, remake: RENOVATE_CHECKED_BRANCHES }) + "\\n");
const { runs } = JSON.parse(readFileSync(dir + "/fake.json", "utf8"));
const n = readFileSync(dir + "/renovate.log", "utf8").trim().split("\\n").length - 1;
const { exit, branches } = runs[Math.min(n, runs.length - 1)];
if (exit === "killed") process.kill(process.pid, "SIGKILL");
if (exit === "bad config") process.exit(process.env.RENOVATE_EXIT_CODE_FOR_ERRORS === "true" ? 5 : 0);
if (exit) process.exit(exit);
writeFileSync(RENOVATE_REPORT_PATH, JSON.stringify({ repositories: { "acme/acme-com": { branches } } }));
`;

// A stand-in for \`gh\`: it answers with the lock of the last Renovate run and the old comment, and logs each call that writes.
const fakeGh = `#!/usr/bin/env bun
import { appendFileSync, readFileSync } from "node:fs";
const dir = process.env.FAKE_DIR;
const args = process.argv.slice(2);
const url = args.find((a) => a.startsWith("repos/"));
const { runs, comment } = JSON.parse(readFileSync(dir + "/fake.json", "utf8"));
const n = readFileSync(dir + "/renovate.log", "utf8").trim().split("\\n").length - 1;
if (process.env.GH_TOKEN !== "app-token") process.exit(4);
if (url.includes("/contents/")) {
  const branch = decodeURIComponent(url.split("?ref=")[1]);
  if (!url.startsWith("repos/acme/acme-com/contents/template/bun.lock")) process.exit(5);
  const { locks } = runs[Math.min(n, runs.length - 1)];
  if (!locks[branch]) { console.error("HTTP 404"); process.exit(1); }
  console.log(JSON.stringify(locks[branch]));
} else if (args.includes("-X")) {
  const input = args.includes("--input") ? JSON.parse(await Bun.stdin.text()).body : undefined;
  appendFileSync(dir + "/writes.log", JSON.stringify({ call: args[args.indexOf("-X") + 1] + " " + url, input }) + "\\n");
} else console.log(comment ?? "");
`;

const all = "renovate/all";
const peers = { adapter: { auth: "<1.8.0" } };
const weekly = {
  branchName: all,
  prNo: 7,
  prTitle: "fix(deps): update all dependencies",
  result: "done",
};
const at = (auth, branch = weekly, adapter = "0.13.1") => ({
  branches: [branch],
  locks: { [branch.branchName]: lockOf({ auth, adapter }, peers) },
});

// The project sits in a subfolder of its repo, whose files the API names from the repo root.
function run({
  runs,
  comment,
  base = lockOf({ auth: "1.7.30", adapter: "0.13.1" }, peers),
  renovate = fakeRenovate,
}) {
  const repo = mkdtempSync(join(tmpdir(), "run-renovate-test-"));
  spawnSync("git", ["init", "-q"], { cwd: repo });
  const write = (path, text, writeFile = writeFileSync) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFile(join(repo, path), text);
  };
  write("template/bun.lock", JSON.stringify(base));
  write("fake.json", JSON.stringify({ runs, comment }));
  write("bin/gh", fakeGh, writeProgram);
  if (renovate) write("template/.github/node_modules/.bin/renovate", renovate, writeProgram);
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "run-renovate.mjs")],
    {
      cwd: join(repo, "template"),
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${join(repo, "bin")}:${process.env.PATH}`,
        FAKE_DIR: repo,
        RUNNER_TEMP: repo,
        RENOVATE_TOKEN: "app-token",
        RENOVATE_REPOSITORIES: "acme/acme-com",
      },
    },
  );
  const log = (name) =>
    existsSync(join(repo, name))
      ? readFileSync(join(repo, name), "utf8").trim().split("\n").map(JSON.parse)
      : [];
  return {
    status,
    output: stdout + stderr,
    renovate: log("renovate.log"),
    writes: log("writes.log"),
  };
}

describe("run-renovate", () => {
  test("runs Renovate once and writes nothing when every version fits", () => {
    expect(run({ runs: [at("1.7.31")] })).toMatchObject({ status: 0, renovate: [{}], writes: [] });
  });

  test("runs Renovate again with the range the other package allows, and says in the PR what is held back", () => {
    const result = run({ runs: [at("1.8.0"), at("1.7.31")] });
    expect(result.status).toBe(0);
    expect(result.renovate).toEqual([
      {},
      {
        rules: JSON.stringify([{ matchPackageNames: ["auth"], allowedVersions: "<1.8.0" }]),
        remake: JSON.stringify([all]),
      },
    ]);
    expect(result.writes).toEqual([
      {
        call: "POST repos/acme/acme-com/issues/7/comments",
        input: expect.stringContaining(
          "| `auth` | `1.7.31` | `1.8.0` | `adapter 0.13.1` allows only `<1.8.0` |",
        ),
      },
    ]);
  });

  test("changes the comment of an earlier run, and deletes it when nothing is held back any more", () => {
    const again = run({ runs: [at("1.8.0"), at("1.7.31")], comment: "55" });
    expect(again.writes).toMatchObject([{ call: "PATCH repos/acme/acme-com/issues/comments/55" }]);
    const over = run({ runs: [at("1.7.31")], comment: "55" });
    expect(over.writes).toEqual([{ call: "DELETE repos/acme/acme-com/issues/comments/55" }]);
  });

  test("keeps the package that asks on its version when no version fits, and says why", () => {
    const base = lockOf({ auth: "1.7.30", adapter: "0.13.1" });
    const moved = { ...at("1.7.31", weekly, "0.14.0") };
    moved.locks[all] = lockOf(
      { auth: "1.7.31", adapter: "0.14.0" },
      { adapter: { auth: "2 || 3" } },
    );
    const fits = at("1.7.31");
    const result = run({ base, runs: [moved, moved, fits] });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.renovate[2].rules)).toEqual([
      { matchPackageNames: ["adapter"], allowedVersions: "0.13.1" },
    ]);
    expect(result.writes[0].input).toContain(
      "| `adapter` | `0.13.1` | `0.14.0` | It needs `auth 2 \\|\\| 3`, and no version of it fits the other packages |",
    );
  });

  test("names the version of the base branch for a held package that the PR removes", () => {
    const base = lockOf({ auth: "1.7.30", adapter: "0.13.1" });
    const moved = at("1.7.31");
    moved.locks[all] = lockOf({ auth: "1.7.31", adapter: "0.14.0" }, { adapter: { auth: "2" } });
    const removed = at("1.7.31");
    removed.locks[all] = lockOf({ auth: "1.7.31" });
    expect(run({ base, runs: [moved, moved, removed] }).writes[0].input).toContain(
      "| `adapter` | `0.13.1` | `0.14.0` |",
    );
    const dropped = at("1.7.31");
    dropped.locks[all] = lockOf({ adapter: "0.13.1" });
    expect(run({ runs: [at("1.8.0"), dropped] }).writes[0].input).toContain(
      "| `auth` | `none` | `1.8.0` |",
    );
  });

  test("fails after three more runs, and names the pair in the PR", () => {
    const result = run({ runs: [at("1.8.0")] });
    expect(result.status).toBe(1);
    expect(result.renovate).toHaveLength(4);
    expect(result.output).toContain("After 3 more runs, renovate/all still holds versions");
    expect(result.writes[0].input).toContain(
      "- `adapter 0.13.1` allows `auth <1.8.0`, and the version here is `1.8.0`.",
    );
  });

  test.each([
    ["with commits by hand", { ...weekly, result: "pr-edited" }],
    [
      "with a security fix",
      { ...weekly, prTitle: "chore(deps): update auth to v1.8.0 [SECURITY]" },
    ],
    // Renovate writes the whole title in lower case in a project whose commitlint asks for it.
    [
      "with a security fix in a lower-case title",
      { ...weekly, prTitle: "chore(deps): update auth to v1.8.0 [security]" },
    ],
  ])("only names the pair in a PR %s, because a new build would lose it", (_, branch) => {
    const result = run({ runs: [at("1.8.0", branch)] });
    expect(result).toMatchObject({ status: 0, renovate: [{}] });
    expect(result.writes[0].input).toContain("Fix them before the merge");
    expect(result.writes[0].input).not.toContain("held back");
  });

  test("leaves a pair that does not fit on the base branch as it is, and names it", () => {
    const base = lockOf({ auth: "1.8.0", adapter: "0.13.1" }, peers);
    const result = run({ base, runs: [at("1.8.1")] });
    expect(result).toMatchObject({ status: 0, renovate: [{}] });
    expect(result.writes[0].input).toContain("did not fit together before this PR either");
  });

  test("fails, naming the branch, when Renovate could not update it, also with no PR", () => {
    const result = run({
      runs: [{ branches: [{ branchName: all, prTitle: "t", result: "error" }], locks: {} }],
    });
    expect(result).toMatchObject({ status: 1, writes: [] });
    expect(result.output).toContain("Renovate could not update renovate/all");
  });

  // Renovate stops on an invalid renovate.json, but by default it still exits with 0.
  test("fails when Renovate stopped on an invalid config", () => {
    expect(run({ runs: [{ exit: "bad config" }] })).toMatchObject({ status: 5, writes: [] });
  });

  test("ends with Renovate's own exit code, and with 1 when Renovate was killed or did not start", () => {
    expect(run({ runs: [{ exit: 3 }] }).status).toBe(3);
    expect(run({ runs: [{ exit: "killed" }] }).status).toBe(1);
    const missing = run({ runs: [], renovate: null });
    expect(missing.status).toBe(1);
    expect(missing.output).toContain(".github/node_modules/.bin/renovate did not start");
  });

  test("fails with its own message when the report has another shape, or GitHub refuses a call", () => {
    const shape = run({ runs: [{}] });
    expect(shape.status).toBe(1);
    expect(shape.output).toContain("has no branches; its shape changed.");
    const refused = run({ runs: [{ branches: [weekly], locks: {} }] });
    expect(refused.status).toBe(1);
    expect(refused.output).toContain("HTTP 404");
  });
});
