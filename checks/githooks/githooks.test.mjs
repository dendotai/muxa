import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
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
});
