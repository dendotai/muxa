import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { writeProgram } from "../tests/programs.mjs";

const ROOT_PACKAGE = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../package.json"), "utf8"),
);

// The root `lint` script is run verbatim in a throwaway monorepo whose `biome`, `lint:md`, `lint:emoji`, `lint:comments` and `lint:workflows` are stubs, so the test exercises the run in each workspace and nothing else.
function monorepo(workspaces, lintWorkflows = "true") {
  const dir = mkdtempSync(join(tmpdir(), "lint-script-"));
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name: "fixture",
      workspaces: ["apps/*"],
      scripts: {
        lint: ROOT_PACKAGE.scripts.lint,
        "lint:md": "true",
        "lint:emoji": "true",
        "lint:comments": "true",
        "lint:workflows": lintWorkflows,
      },
    }),
  );
  const bin = join(dir, "node_modules/.bin");
  mkdirSync(bin, { recursive: true });
  writeProgram(join(bin, "biome"), "#!/bin/sh\nexit 0\n");
  for (const [name, scripts] of Object.entries(workspaces)) {
    mkdirSync(join(dir, "apps", name), { recursive: true });
    writeFileSync(join(dir, "apps", name, "package.json"), JSON.stringify({ name, scripts }));
  }
  return dir;
}

function lint(workspaces, lintWorkflows) {
  const dir = monorepo(workspaces, lintWorkflows);
  try {
    return spawnSync("bun", ["run", "lint"], { cwd: dir, encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("root lint script", () => {
  test("fails when a workspace's own lint script fails", () => {
    const result = lint({ a: { lint: "exit 3" }, b: { test: "true" } });
    expect(result.status).not.toBe(0);
  });

  test("fails when the check of the workflow files fails", () => {
    expect(lint({ a: { lint: "true" } }, "exit 3").status).not.toBe(0);
  });

  test("passes when every workspace lint script passes", () => {
    const result = lint({ a: { lint: "true" }, b: { test: "true" } });
    expect(result.status).toBe(0);
  });

  test("passes when no workspace has a lint script", () => {
    const result = lint({ a: { test: "true" } });
    expect(result.status).toBe(0);
  });
});
