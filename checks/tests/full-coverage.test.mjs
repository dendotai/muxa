import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import oneTemporaryDirectory from "./one-temporary-directory.ts";
import { runProgram } from "./programs.mjs";
import { failOnWarnings, unitTests } from "./unit-tests.ts";

const NODE_MODULES = join(import.meta.dirname, "../../node_modules");

const SIGN = `export function sign(n) {
  if (n < 0) return "minus";
  return n > 0 ? "plus" : "zero";
}
`;
const signTest = (...cases) => `import { expect, test } from "vitest";
import { sign } from "./sign.mjs";
test("sign", () => { ${cases.map(([n, text]) => `expect(sign(${n})).toBe("${text}");`).join(" ")} });
`;

/** A project of its own per test, so that the tests run beside each other: `write` adds a file, and `run` runs Vitest with the shared settings and gives its exit code and the faults it prints. */
function newProject(tests = signTest([-1, "minus"], [1, "plus"], [0, "zero"])) {
  const project = mkdtempSync(join(tmpdir(), "full-coverage-"));
  symlinkSync(NODE_MODULES, join(project, "node_modules"));
  const write = (path, text) => {
    mkdirSync(dirname(join(project, path)), { recursive: true });
    writeFileSync(join(project, path), text);
  };
  write("package.json", `{ "type": "module" }`);
  write("src/sign.mjs", SIGN);
  write("src/sign.test.mjs", tests);
  write("e2e/sign.e2e.test.ts", "");

  async function run(options, expectedWarnings) {
    // Vitest kills a fork that takes over half a second to stop, and on a busy machine that cuts the coverage file the fork writes for this run. A thread writes none.
    write(
      "vitest.config.ts",
      `export default ${JSON.stringify({ test: { pool: "threads", fsModuleCache: false, include: ["src/**/*.test.mjs"], ...unitTests(options), ...failOnWarnings(expectedWarnings) } })};
`,
    );
    const { status, stdout, stderr } = await runProgram(
      process.execPath,
      [join(NODE_MODULES, "vitest/vitest.mjs"), "run", "--coverage"],
      { cwd: project, env: { ...process.env, NO_COLOR: "1" } },
    );
    const faults = stderr.split("\n").filter((line) => line.startsWith("- "));
    return { status, faults, output: `${stdout}${stderr}` };
  }
  return { project, write, run };
}

describe.concurrent("the 100% check", () => {
  test("passes when the tests run every line, function and branch", async () => {
    const { run } = newProject();
    const { status, output } = await run();
    expect(status, output).toBe(0);
  });

  test("names the branches that no test runs, with their lines", async () => {
    const { write, run } = newProject();
    write("src/sign.test.mjs", signTest([1, "plus"]));
    const { status, faults } = await run();
    expect(status).toBe(1);
    expect(faults).toEqual(["- src/sign.mjs: no test runs 2 branches (line 2, 3)"]);
  });

  test("counts the way past an `if` that has no `else`", async () => {
    const { write, run } = newProject();
    write("src/sign.test.mjs", signTest([-1, "minus"]));
    expect((await run()).faults).toEqual([
      "- src/sign.mjs: no test runs 1 line (line 3)",
      "- src/sign.mjs: no test runs 3 branches (line 2, 3)",
    ]);
  });

  test("counts a new file that no test imports", async () => {
    const { write, run } = newProject();
    write("src/new.mjs", "export const twice = (n) => n * 2;\n");
    expect((await run()).faults).toEqual([
      "- src/new.mjs: no test runs 1 line (line 1)",
      "- src/new.mjs: no test runs 1 function (line 1)",
    ]);
  });

  test("counts a script that a test starts as a program of its own", async () => {
    const { write, run } = newProject();
    write("src/hello.mjs", 'console.log(process.argv[2] ? "hello" : "nobody");\n');
    write(
      "src/hello.test.mjs",
      `import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
const run = (...args) => execFileSync(process.execPath, [import.meta.dirname + "/hello.mjs", ...args], { encoding: "utf8" });
test("hello", () => { expect(run("Ada")).toBe("hello\\n"); expect(run()).toBe("nobody\\n"); });
`,
    );
    const { status, output } = await run();
    expect(status, output).toBe(0);
  });

  test("leaves the tests of a directory whose name starts with a dot out, and counts its code", async () => {
    const { write, run } = newProject();
    write(".scripts/hello.mjs", `export const hello = () => "hello";\n`);
    write(".scripts/hello.test.mjs", "");
    expect((await run({ source: [".scripts/**/*.mjs"] })).faults).toEqual([
      "- .scripts/hello.mjs: no test runs 1 line (line 1)",
      "- .scripts/hello.mjs: no test runs 1 function (line 1)",
    ]);
  });

  test("counts what a built file runs in its source, together with what a test runs in the source itself", async () => {
    const { project, write, run } = newProject();
    execFileSync("bun", ["build", "src/sign.mjs", "--outdir=dist", "--sourcemap=linked"], {
      cwd: project,
    });
    write(
      "src/sign.test.mjs",
      `${signTest([-1, "minus"])}
import { sign as built } from "../dist/sign.js";
test("the build", () => { expect(built(1)).toBe("plus"); });
`,
    );
    const options = { source: ["src/**/*.mjs"], built: ["dist/sign.js"] };
    expect((await run(options)).faults).toEqual(["- src/sign.mjs: no test runs 1 branch (line 3)"]);
  });

  test("fails on a file that Vitest cannot read, which its own report leaves out", async () => {
    const { write, run } = newProject();
    write("src/broken.mjs", "export const = 1;\n");
    expect((await run()).faults).toEqual([
      "- src/broken.mjs: Vitest cannot read this file, so nothing in it is counted",
    ]);
  });

  test("fails on a comment that skips code", async () => {
    const { write, run } = newProject();
    write("src/sign.mjs", `/* v8 ignore next */\n${SIGN}`);
    expect((await run()).faults).toContain(
      "- src/sign.mjs: has a comment that skips code; write the test or an exception",
    );
  });
});

describe.concurrent("a warning", () => {
  const warns = (line) => `import { expect, test } from "vitest";
import { sign } from "./sign.mjs";
test("sign", () => { expect([-1, 0, 1].map(sign)).toEqual(["minus", "zero", "plus"]); ${line} });
`;

  test.each([
    ["a text", 'console.warn("low disk", 7);', "console.warn: low disk [object Number]"],
    ["an error", 'console.error(new Error("no answer"));', "console.error: no answer"],
    ["nothing", "console.error(null);", "console.error: [object Null]"],
  ])("that prints %s and that nothing expects fails its test", async (_, line, printed) => {
    const { write, run } = newProject();
    write("src/sign.test.mjs", warns(line));
    const { status, output } = await run();
    expect(status).toBe(1);
    expect(output).toContain(printed);
    expect(output).toContain("1 failed");
  });

  test("that a file prints while it loads fails the file", async () => {
    const { write, run } = newProject();
    write("src/sign.test.mjs", `console.warn("too early");\n${warns("")}`);
    const { status, output } = await run();
    expect(status).toBe(1);
    expect(output).toContain("console.warn: too early");
  });

  test("passes when the workspace expects it, or when the test replaces the call", async () => {
    const { write, run } = newProject();
    write("src/sign.test.mjs", warns('console.warn("disk 7 \\x1b[33mis\\x1b[0m low");'));
    const expectedWarnings = [{ text: "is low", reason: "a sample" }];
    expect((await run({}, expectedWarnings)).status).toBe(0);
    write(
      "src/sign.test.mjs",
      `import { vi } from "vitest";\n${warns('vi.spyOn(console, "warn").mockImplementation(() => {}); console.warn("low disk");')}`,
    );
    expect((await run()).status).toBe(0);
  });
});

describe.concurrent("an exception", () => {
  const exceptions = (numbers) => ({
    exceptions: {
      "src/sign.mjs": { reason: "connects parts", test: "e2e/sign.e2e.test.ts", ...numbers },
    },
  });
  const withTwoBranchesLeft = () => newProject(signTest([1, "plus"]));

  test("passes with the exact numbers", async () => {
    const { run } = withTwoBranchesLeft();
    const { status, output } = await run(exceptions({ branches: 2 }));
    expect(status, output).toBe(0);
  });

  test("fails when the file gets worse than its numbers", async () => {
    const { run } = withTwoBranchesLeft();
    expect((await run(exceptions({ branches: 1 }))).faults).toEqual([
      "- src/sign.mjs: no test runs 2 branches, and its exception allows 1 (line 2, 3)",
    ]);
  });

  test("fails when the file gets better, so the list only shrinks", async () => {
    const { run } = withTwoBranchesLeft();
    expect((await run(exceptions({ branches: 3 }))).faults).toEqual([
      "- src/sign.mjs: no test runs 2 branches; lower its exception from 3",
    ]);
  });

  test("fails with another reason, with no test, and for a file that is gone", async () => {
    const { run } = withTwoBranchesLeft();
    const { faults } = await run({
      exceptions: {
        "src/sign.mjs": { reason: "hard to test", test: "e2e/gone.ts", branches: 2 },
        "src/gone.mjs": { reason: "connects parts", test: "e2e/sign.e2e.test.ts", lines: 1 },
      },
    });
    expect(faults).toEqual([
      '- src/sign.mjs: the reason of an exception is "connects parts" or "needs an outside service"',
      '- src/sign.mjs: an exception names the file of the test that covers it, not "e2e/gone.ts"',
      "- src/gone.mjs: is an exception, and no counted file has this path",
    ]);
  });
});

describe("the temporary directory of a run", () => {
  const before = process.env.TMPDIR;

  test("takes every temporary directory of the run, and is deleted after it", () => {
    const tearDown = oneTemporaryDirectory();
    const left = mkdtempSync(join(tmpdir(), "left-by-a-failed-test-"));
    tearDown();
    expect(existsSync(left)).toBe(false);
    expect(process.env.TMPDIR).toBe(before);
  });

  test("deletes what a run that was stopped by force left, and leaves a run that still goes on alone", () => {
    const { pid: ended } = spawnSync(process.execPath, ["--version"]);
    const stopped = mkdtempSync(join(tmpdir(), `test-run-${ended}-`));
    const running = mkdtempSync(join(tmpdir(), `test-run-${process.ppid}-`));
    // A process of another user answers a signal with "not allowed", so it is there.
    const ofAnother = mkdtempSync(join(tmpdir(), "test-run-1-"));
    oneTemporaryDirectory()();
    expect([stopped, running, ofAnother].map((path) => existsSync(path))).toEqual([
      false,
      true,
      true,
    ]);
  });

  test("goes on when it may not delete what another run left", () => {
    const { pid: ended } = spawnSync(process.execPath, ["--version"]);
    const locked = mkdtempSync(join(tmpdir(), `test-run-${ended}-`));
    mkdirSync(join(locked, "directory"));
    writeFileSync(join(locked, "directory/file"), "");
    chmodSync(join(locked, "directory"), 0o500);
    try {
      oneTemporaryDirectory()();
      expect(existsSync(locked)).toBe(true);
    } finally {
      chmodSync(join(locked, "directory"), 0o700);
    }
  });

  test("works on a machine that sets no TMPDIR", () => {
    delete process.env.TMPDIR;
    try {
      oneTemporaryDirectory()();
      expect(process.env.TMPDIR).toBeUndefined();
    } finally {
      process.env.TMPDIR = before;
    }
  });
});
