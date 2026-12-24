import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { parseLock, projectRoot } from "./bun-lock.mjs";

let project;
const from = (folder) => vi.spyOn(process, "cwd").mockReturnValue(join(project, folder));

beforeEach(() => {
  project = realpathSync(mkdtempSync(join(tmpdir(), "bun-lock-")));
  for (const folder of ["packages/api", ".github/workflows"]) {
    mkdirSync(join(project, folder), { recursive: true });
  }
});
afterEach(() => vi.restoreAllMocks());

test("a comma after the last item is no fault, and a comma in a name stays", () => {
  expect(parseLock('{\n  "packages": {\n    "a, }": ["a@1.0.0", ],\n  },\n}\n')).toEqual({
    packages: { "a, }": ["a@1.0.0"] },
  });
});

test("the project is found from its own folder, a package's and .github, which has a bun.lock of its own", () => {
  writeFileSync(join(project, "bun.lock"), "{}");
  writeFileSync(join(project, ".github/bun.lock"), "{}");
  for (const folder of ["", "packages/api", ".github", ".github/workflows"]) {
    from(folder);
    expect(projectRoot()).toBe(project);
  }
});
