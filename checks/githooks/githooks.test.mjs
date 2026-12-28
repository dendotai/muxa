import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";

const ROOT = join(import.meta.dirname, "../..");
const HOOKS_DIR = join(ROOT, ".githooks");
const SCRIPTS = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts;

// Without `set -e`, a failing line before the last one lets the commit through. Each hook file says why it has the `unset`.
const HEADER = ["#!/bin/sh", "set -e", "unset GIT_DIR GIT_INDEX_FILE GIT_PREFIX"];

describe("git hooks", () => {
  describe("`install.mjs`", () => {
    const install = (cwd, ci, extra) => {
      const { CI: _, ...rest } = process.env;
      const env = { ...rest, ...extra };
      return spawnSync(process.execPath, [join(import.meta.dirname, "install.mjs")], {
        cwd,
        env: ci === undefined ? env : { ...env, CI: ci },
      });
    };
    const hooksPath = (cwd) =>
      spawnSync("git", ["config", "--local", "core.hooksPath"], {
        cwd,
        encoding: "utf8",
      }).stdout.trim();
    const tempDirs = [];
    const tempDir = () => {
      tempDirs.push(mkdtempSync(join(tmpdir(), "githooks-")));
      return tempDirs.at(-1);
    };
    afterAll(() => {
      for (const dir of tempDirs) rmSync(dir, { recursive: true });
    });
    const tempRepo = () => {
      const dir = tempDir();
      spawnSync("git", ["init", "--quiet"], { cwd: dir });
      return dir;
    };

    test("is what the root `prepare` script runs", () => {
      expect(SCRIPTS.prepare).toBe("bun checks/githooks/install.mjs");
    });

    test("points git at .githooks", () => {
      const repo = tempRepo();
      expect(install(repo).status).toBe(0);
      expect(hooksPath(repo)).toBe(".githooks");
    });

    test("points git at .githooks with `CI=false`", () => {
      const repo = tempRepo();
      expect(install(repo, "false").status).toBe(0);
      expect(hooksPath(repo)).toBe(".githooks");
    });

    test("leaves the hooks off in CI, where a release push would run pre-push", () => {
      const repo = tempRepo();
      expect(install(repo, "true").status).toBe(0);
      expect(hooksPath(repo)).toBe("");
    });

    test("passes in a directory with no git repo, so `bun install` passes there", () => {
      expect(install(tempDir()).status).toBe(0);
    });

    test("fails when git cannot run, so nobody works on with the hooks off", () => {
      const repo = tempRepo();
      expect(install(repo, undefined, { PATH: tempDir() }).status).toBe(1);
    });

    test("leaves the hooks of an outer repo alone, when the project is a copy inside it", () => {
      const outer = tempRepo();
      const copy = join(outer, "copy");
      mkdirSync(copy);
      expect(install(copy).status).toBe(0);
      expect(hooksPath(outer)).toBe("");
    });
  });

  // Finder puts a `.DS_Store` in a directory it opens.
  const hooks = readdirSync(HOOKS_DIR).filter((name) => !name.startsWith("."));

  for (const hook of hooks) {
    describe(hook, () => {
      const lines = readFileSync(join(HOOKS_DIR, hook), "utf8").split("\n");

      test("is executable, because git skips a hook file it cannot run", () => {
        expect(statSync(join(HOOKS_DIR, hook)).mode & 0o111).not.toBe(0);
      });

      test("has the header lines", () => {
        const code = lines.filter((line) => !line.startsWith("# "));
        expect(code.slice(0, HEADER.length)).toEqual(HEADER);
      });

      test("has the line that stops it when node_modules is missing", () => {
        expect(lines.some((line) => line.startsWith("[ -d node_modules ] || "))).toBe(true);
      });

      test("runs the root script named after it", () => {
        expect(lines.some((line) => line.startsWith(`bun run githook:${hook}`))).toBe(true);
        expect(SCRIPTS[`githook:${hook}`]).toBeTypeOf("string");
      });
    });
  }

  describe("a push of code that already passed", () => {
    const directory = mkdtempSync(join(tmpdir(), "pre-push-"));
    afterAll(() => rmSync(directory, { recursive: true }));
    // Stands in for `bun`: says that the checks ran, changes a file when a test asks for it, and fails while the file `broken` exists.
    writeFileSync(
      join(directory, "bun"),
      '#!/bin/sh\necho CHECKS RAN\n[ -z "$EDIT_DURING_CHECKS" ] || echo edit >> code\n[ ! -e broken ]\n',
      { mode: 0o755 },
    );
    const { GIT_DIR: _, GIT_INDEX_FILE: __, GIT_PREFIX: ___, ...rest } = process.env;
    // No global settings, because `checks.runner` can stand there.
    const env = {
      ...rest,
      PATH: `${directory}:${process.env.PATH}`,
      GIT_CONFIG_GLOBAL: "/dev/null",
    };
    const git = (cwd, ...args) => {
      const identity = ["-c", "user.name=Ada", "-c", "user.email=ada@example.com"];
      const { status, stdout, stderr } = spawnSync(
        "git",
        [...identity, "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args],
        { cwd, encoding: "utf8", env },
      );
      if (status !== 0) throw new Error(stderr);
      return stdout.trim();
    };
    const commit = (cwd, content) => {
      writeFileSync(join(cwd, "code"), content);
      git(cwd, "add", ".");
      git(cwd, "commit", "--quiet", "--message", content);
    };
    const newRepo = () => {
      const repo = mkdtempSync(join(directory, "repo-"));
      git(repo, "init", "--quiet");
      mkdirSync(join(repo, "node_modules"));
      commit(repo, "first");
      return repo;
    };
    /** Runs the hook as git does for a push of `commits`, and says whether the checks ran. */
    const push = (cwd, { commits = ["HEAD"], ...extra } = {}) => {
      const lines = commits.map((name) => {
        const hash = name === "deleted" ? "0".repeat(40) : git(cwd, "rev-parse", name);
        return `refs/heads/a ${hash} refs/heads/a ${"0".repeat(40)}\n`;
      });
      const { status, stdout, stderr } = spawnSync(join(HOOKS_DIR, "pre-push"), {
        cwd,
        encoding: "utf8",
        input: lines.join(""),
        env: { ...env, ...extra },
      });
      return { status, ran: stdout.includes("CHECKS RAN"), says: stderr };
    };
    const RAN = { status: 0, ran: true, says: "" };
    const SKIPPED = {
      status: 0,
      ran: false,
      says: "This code already passed the pre-push checks, so they don't run again.\n",
    };

    test("skips the checks, also with a new commit message", () => {
      const repo = newRepo();
      expect(push(repo)).toEqual(RAN);
      expect(push(repo)).toEqual(SKIPPED);
      git(repo, "commit", "--quiet", "--amend", "--message", "Another message");
      expect(push(repo)).toEqual(SKIPPED);
    });

    test("runs them for a changed line", () => {
      const repo = newRepo();
      push(repo);
      commit(repo, "second");
      expect(push(repo)).toEqual(RAN);
    });

    test("runs them while a file is not committed, and that run counts for no commit", () => {
      const repo = newRepo();
      writeFileSync(join(repo, "new-file"), "");
      expect(push(repo)).toEqual(RAN);
      rmSync(join(repo, "new-file"));
      expect(push(repo)).toEqual(RAN);
      writeFileSync(join(repo, "new-file"), "");
      expect(push(repo)).toEqual(RAN);
    });

    test("a file edited during the checks makes the run count for no commit", () => {
      const repo = newRepo();
      expect(push(repo, { EDIT_DURING_CHECKS: "1" })).toEqual(RAN);
      git(repo, "checkout", "--quiet", "code");
      expect(push(repo)).toEqual(RAN);
    });

    test("runs them for a commit that is not the one checked out", () => {
      const repo = newRepo();
      push(repo);
      commit(repo, "second");
      push(repo);
      expect(push(repo, { commits: ["HEAD", "HEAD~1"] })).toEqual(RAN);
    });

    test("a push that changes only text runs none, and one more changed file runs them", () => {
      const repo = newRepo();
      git(repo, "update-ref", "refs/remotes/origin/dev", "HEAD");
      writeFileSync(join(repo, "notes.md"), "text");
      git(repo, "add", ".");
      git(repo, "commit", "--quiet", "--message", "text");
      expect(push(repo)).toEqual({
        status: 0,
        ran: false,
        says: "Only text changed, so the pre-push checks don't run.\n",
      });
      commit(repo, "second");
      expect(push(repo)).toEqual(RAN);
    });

    test("a runner of the computer gets the checks, and its failure stops the push", () => {
      const repo = newRepo();
      const runner = join(directory, "runner");
      writeFileSync(runner, '#!/bin/sh\necho "RUNNER $*" >&2\n[ ! -e broken ]\n', { mode: 0o755 });
      git(repo, "config", "checks.runner", runner);
      const away = "RUNNER 600 cd ./ && bun run githook:pre-push\n";
      expect(push(repo)).toEqual({ status: 0, ran: false, says: away });
      expect(push(repo)).toEqual(SKIPPED);
      writeFileSync(join(repo, "broken"), "");
      commit(repo, "second");
      expect(push(repo)).toEqual({ status: 1, ran: false, says: away });
    });

    test("runs them again after a failure", () => {
      const repo = newRepo();
      writeFileSync(join(repo, "broken"), "");
      commit(repo, "second");
      expect(push(repo)).toMatchObject({ status: 1, ran: true });
      expect(push(repo)).toMatchObject({ status: 1, ran: true });
    });

    test("a worktree skips what its clone passed", () => {
      const repo = newRepo();
      push(repo);
      const worktree = join(directory, "worktree");
      git(repo, "worktree", "add", "--quiet", worktree);
      mkdirSync(join(worktree, "node_modules"));
      expect(push(worktree)).toEqual(SKIPPED);
    });

    test("a push that only deletes a branch checks nothing and says nothing", () => {
      expect(push(newRepo(), { commits: ["deleted"] })).toEqual({
        status: 0,
        ran: false,
        says: "",
      });
    });
  });
});
