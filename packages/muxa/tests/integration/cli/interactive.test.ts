import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { text as streamText } from "node:stream/consumers";
import { fixturesPath, muxaPath, muxaRuntime } from "@tests/helpers/constants";
import { createRootDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { processesOf } from "@tests/helpers/muxa-runner";
import { StdinSimulator } from "@tests/helpers/stdin-simulator";
import { runInTerminal } from "@tests/helpers/terminal-runner";
import { afterEach, describe, expect, it } from "vitest";

const cwd = path.join(fixturesPath, "basic-npm");
const duplicateArgs = ["-c", "echo 1", "name", "-c", "echo 2", "name"];

// A terminal sends each key as the user presses it, so the prompt answers on the first y or n
function promptInTerminal(args: string[] = duplicateArgs) {
  return runInTerminal(args, { cwd, env: { MUXA_TEST_MODE: "true" } });
}

// A pipe sends whole lines, so the prompt reads words and asks again on anything else
function promptOverPipe(args: string[] = duplicateArgs) {
  const proc = spawn(muxaRuntime, [muxaPath, ...args], {
    stdio: ["pipe", "pipe", "pipe"],
    cwd,
    env: { ...process.env, MUXA_TEST_MODE: "true" },
  });
  return new StdinSimulator(proc);
}

describe("Duplicate process names in a terminal", () => {
  it("warns about the duplicate name and starts on y", async () => {
    const run = promptInTerminal(["-c", "echo 1", "test", "-c", "echo 2", "test"]);
    await run.waitFor(/Continue with duplicate names\? \(y\/N\)/);
    expect(run.output()).toContain("Warning: Duplicate tab name detected: test");

    run.type("y");
    expect(await run.exited()).toBe(0);
    expect(processesOf(run.output())).not.toEqual([]);
  });

  it("lists every duplicated name", async () => {
    const run = promptInTerminal([
      ...["-c", "echo 1", "test", "-c", "echo 2", "test"],
      ...["-c", "echo 3", "other", "-c", "echo 4", "other"],
    ]);
    await run.waitFor(/Continue with duplicate names/);
    expect(run.output()).toContain("Warning: Duplicate tab names detected: test, other");

    run.type("y");
    expect(await run.exited()).toBe(0);
  });

  for (const key of ["y", "Y"]) {
    it(`starts on ${JSON.stringify(key)}`, async () => {
      const run = promptInTerminal();
      await run.waitFor(/Continue with duplicate names/);
      run.type(key);
      expect(await run.exited()).toBe(0);
    });
  }

  const stopKeys: [label: string, key: string][] = [
    ["n", "n"],
    ["N", "N"],
    ["Enter", "\r"],
  ];
  for (const [label, key] of stopKeys) {
    it(`stops on ${label}`, async () => {
      const run = promptInTerminal();
      await run.waitFor(/Continue with duplicate names/);
      run.type(key);
      expect(await run.exited()).toBe(1);
      expect(processesOf(run.output())).toEqual([]);
    });
  }

  it("stops on SIGINT at Ctrl+C", async () => {
    const run = promptInTerminal();
    await run.waitFor(/Continue with duplicate names/);
    run.type("\x03");
    await run.exited();
    expect(run.signal()).toBe("SIGINT");
    expect(processesOf(run.output())).toEqual([]);
  });

  it("asks again on other keys until y or n", async () => {
    const run = promptInTerminal();
    await run.waitFor(/Continue with duplicate names/);
    run.type("x");
    await run.waitFor(/Press y or n\.\r?\n/);
    run.type("y");
    expect(await run.exited()).toBe(0);
    expect(run.output()).not.toContain("Latin layout");
  });

  it("reads keys typed together one at a time", async () => {
    const run = promptInTerminal();
    await run.waitFor(/Continue with duplicate names/);
    run.type("xy");
    expect(await run.exited()).toBe(0);
  });

  it("asks for a Latin layout on a letter of a layout it does not know, and waits", async () => {
    const run = promptInTerminal();
    await run.waitFor(/Continue with duplicate names/);
    run.type("ก");
    await run.waitFor(/switch to a Latin layout\.\r?\nContinue with duplicate names\? \(y\/N\)/);
    run.type("y");
    expect(await run.exited()).toBe(0);
  });

  describe("on a Russian layout", () => {
    it("starts on the key under Y", async () => {
      const run = promptInTerminal();
      await run.waitFor(/Continue with duplicate names/);
      run.type("н");
      expect(await run.exited()).toBe(0);
    });

    it("stops on the key under N", async () => {
      const run = promptInTerminal();
      await run.waitFor(/Continue with duplicate names/);
      run.type("т");
      expect(await run.exited()).toBe(1);
      expect(processesOf(run.output())).toEqual([]);
    });
  });
});

describe("Duplicate process names over a pipe", () => {
  const timeout = 5000;

  for (const answer of ["y", "yes", "YES", "yEs", "н"]) {
    it(`starts on the line ${JSON.stringify(answer)}`, async () => {
      const simulator = promptOverPipe();
      await simulator.waitForOutput(/Continue with duplicate names/, timeout);
      await simulator.write(`${answer}\n`);
      expect(await simulator.waitForExit(timeout)).toBe(0);
    });
  }

  for (const answer of ["n", "no", "NO", "nO", "т", ""]) {
    it(`stops on the line ${JSON.stringify(answer)}`, async () => {
      const simulator = promptOverPipe();
      await simulator.waitForOutput(/Continue with duplicate names/, timeout);
      await simulator.write(`${answer}\n`);
      expect(await simulator.waitForExit(timeout)).toBe(1);
    });
  }

  for (const answer of ["invalid", "у"]) {
    it(`asks again after the line ${JSON.stringify(answer)}`, async () => {
      const simulator = promptOverPipe();
      await simulator.waitForOutput(/Continue with duplicate names/, timeout);
      await simulator.write(`${answer}\n`);
      await simulator.waitForOutput(
        /Press y or n\.\n[\s\S]*Continue with duplicate names\? \(y\/N\)/,
        timeout,
      );
      await simulator.write("n\n");
      expect(await simulator.waitForExit(timeout)).toBe(1);
    });
  }
});

describe("A start with no terminal on its input", () => {
  afterEach(deleteCreatedDirs);

  it("prints Stdin is not a tty, exits with 1, and starts no runner", async () => {
    const dir = createRootDir();
    const env: NodeJS.ProcessEnv = { ...process.env, MUXA_DEBUG: "1" };
    delete env.MUXA_TEST_MODE;
    delete env.MUXA_RUNNING;
    const proc = spawn(muxaRuntime, [muxaPath, "-c", "sleep 30", "nap"], {
      cwd: dir,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const [stdout, stderr, code] = await Promise.all([
      streamText(proc.stdout),
      streamText(proc.stderr),
      new Promise((resolve) => proc.on("exit", resolve)),
    ]);
    expect(code).toBe(1);
    expect(stderr).toContain("Error: Stdin is not a tty.");
    expect(stderr).not.toMatch(/Executing: dekit .*'(up|reload)'/);
    expect(stdout).toBe("");
    expect(fs.existsSync(path.join(dir, ".muxa", "runners"))).toBe(false);
  });
});
