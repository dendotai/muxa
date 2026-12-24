import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, expect, test } from "vitest";

const TESTS = import.meta.dirname;
const NODE_MODULES = join(TESTS, "../../node_modules");
const SCRIPT = join(TESTS, "longer-exceptions.mjs");

// A git hook exports `GIT_DIR`, and git here would then write to this repo.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
);

let project;
const git = (...args) =>
  execFileSync("git", ["-c", "user.name=ada", "-c", "user.email=ada@example.com", ...args], {
    cwd: project,
    env,
    encoding: "utf8",
  });
const write = (path, text) => {
  mkdirSync(dirname(join(project, path)), { recursive: true });
  writeFileSync(join(project, path), text);
};
const config = (options) => `import { unitTests } from "../../checks/tests/unit-tests.ts";
export default { test: { ...unitTests(${JSON.stringify(options)}) } };
`;
const exception = (numbers) => ({
  reason: "connects parts",
  test: "e2e/page.e2e.test.ts",
  ...numbers,
});
const commit = () => {
  git("add", "-A");
  git("-c", "commit.gpgsign=false", "commit", "-q", "--no-verify", "-m", "base");
};
const notes = () => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, "HEAD"], {
    cwd: project,
    env,
    encoding: "utf8",
  });
  expect(status, stderr).toBe(0);
  return stdout.split("\n").filter((line) => line.startsWith("- "));
};

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "longer-exceptions-"));
  git("init", "-q");
  write(".gitignore", "node_modules\n");
  symlinkSync(NODE_MODULES, join(project, "node_modules"));
  cpSync(TESTS, join(project, "checks/tests"), { recursive: true });
  write("apps/web/src/page.ts", "export const page = 1;\n");
  write("apps/web/src/server.ts", "export const server = 1;\n");
});

test("a PR that changes no exception gets no note", () => {
  write(
    "apps/web/vitest.config.ts",
    config({ exceptions: { "src/server.ts": exception({ lines: 2 }) } }),
  );
  commit();
  write("apps/web/src/new.ts", "export const added = 1;\n");
  expect(notes()).toEqual([]);
});

test("a new exception and a higher number are named, a lower number is not", () => {
  write(
    "apps/web/vitest.config.ts",
    config({
      exceptions: {
        "src/page.ts": exception({ lines: 2 }),
        "src/server.ts": exception({ lines: 5, branches: 3 }),
      },
    }),
  );
  commit();
  write(
    "apps/web/vitest.config.ts",
    config({
      exceptions: {
        "src/page.ts": exception({ lines: 2, functions: 1 }),
        "src/server.ts": exception({ lines: 4, branches: 3 }),
        "src/start.ts": exception({ lines: 1 }),
      },
    }),
  );
  expect(notes()).toEqual([
    "- `apps/web/src/page.ts`: 2 lines (was 2), 1 function (was 0); connects parts, covered by `e2e/page.e2e.test.ts`",
    "- `apps/web/src/start.ts`: 1 line; connects parts, covered by `e2e/page.e2e.test.ts`",
  ]);
});

test("a source file that a workspace now leaves out is named, a deleted one is not", () => {
  write("apps/web/vitest.config.ts", config({}));
  commit();
  rmSync(join(project, "apps/web/src/server.ts"));
  write("apps/web/vitest.config.ts", config({ leftOut: ["src/**"] }));
  expect(notes()).toEqual(["- `apps/web/src/page.ts`: no longer counts"]);
});

test("a workspace that drops the check has every file named", () => {
  write("apps/web/vitest.config.ts", config({}));
  commit();
  write("apps/web/vitest.config.ts", "export default {};\n");
  expect(notes()).toEqual([
    "- `apps/web/src/page.ts`: no longer counts",
    "- `apps/web/src/server.ts`: no longer counts",
  ]);
});

test("the first exceptions of a workspace are all new", () => {
  write("apps/web/vitest.config.ts", "export default {};\n");
  commit();
  write(
    "apps/web/vitest.config.ts",
    config({ exceptions: { "src/server.ts": exception({ branches: 2 }) } }),
  );
  expect(notes()).toEqual([
    "- `apps/web/src/server.ts`: 2 branches; connects parts, covered by `e2e/page.e2e.test.ts`",
  ]);
});

test("a config may import a package that only its own workspace has, in a PR that also adds a workspace", () => {
  write("apps/web/node_modules/plugin/package.json", `{ "type": "module", "main": "index.js" }`);
  write("apps/web/node_modules/plugin/index.js", "export default {};\n");
  write("apps/web/vitest.config.ts", `import "plugin";\n${config({})}`);
  commit();
  write("packages/new/node_modules/plugin/index.js", "");
  write("apps/web/vitest.config.ts", `import "plugin";\n${config({ leftOut: ["src/server.ts"] })}`);
  expect(notes()).toEqual(["- `apps/web/src/server.ts`: no longer counts"]);
});
