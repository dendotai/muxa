import { spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import { muxaPath, muxaRuntime } from "@tests/helpers/constants";
import { cleanupFixture, createRootPackageWorkspace } from "@tests/helpers/fixture-helpers";
import { waitUntil } from "@tests/helpers/wait-until";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dekitBinaryPath } from "@/dekit";
import { runnerRuns } from "@/runner";

const toDelete: string[] = [];
afterEach(() => toDelete.splice(0).forEach(cleanupFixture));

const createFolder = () => {
  const dir = createRootPackageWorkspace({ muxa: { processListTitle: "dev" } });
  toDelete.push(dir);
  return dir;
};
const rootOf = (cwd: string) => path.join(fs.realpathSync(cwd), ".muxa", "dev");

vi.setConfig({ testTimeout: 15000 });

/** muxa with stdin from /dev/null and its output in pipes, as in CI or a script */
function startWithNoTerminal(args: string[], cwd: string) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.MUXA_TEST_MODE;
  delete env.MUXA_RUNNING;
  const proc = spawn(muxaRuntime, [muxaPath, ...args], {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  proc.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
  });
  proc.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const exited = once(proc, "exit") as Promise<[number | null, NodeJS.Signals | null]>;
  return {
    proc,
    stdout: () => stdout,
    async exited(timeout = 10000) {
      const timer = setTimeout(() => proc.kill("SIGKILL"), timeout);
      const [code, signal] = await exited;
      clearTimeout(timer);
      if (signal === "SIGKILL") {
        throw new Error(
          `muxa did not exit in ${timeout}ms.\nstdout:\n${stdout}\nstderr:\n${stderr}`,
        );
      }
      return code;
    },
  };
}

describe("muxa with no terminal", () => {
  it("prints the lines of one process as written and exits with its code", async () => {
    const cwd = createFolder();
    const run = startWithNoTerminal(["-c", "echo first; echo second; exit 3", "api"], cwd);

    expect(await run.exited()).toBe(3);
    expect(run.stdout()).toBe("first\nsecond\n");
    expect(runnerRuns(dekitBinaryPath(), rootOf(cwd))).toBe(false);
  });

  it("prints each line of several processes after the tab name", async () => {
    const cwd = createFolder();
    const run = startWithNoTerminal(
      ["-c", "echo from-alpha", "alpha", "-c", "sleep 0.5; echo from-beta", "beta"],
      cwd,
    );

    expect(await run.exited()).toBe(0);
    expect(run.stdout().split("\n").filter(Boolean).sort()).toEqual([
      "[alpha] from-alpha",
      "[beta] from-beta",
    ]);
    expect(runnerRuns(dekitBinaryPath(), rootOf(cwd))).toBe(false);
  });

  it("waits for a process that starts after its --dep", async () => {
    const cwd = createFolder();
    const run = startWithNoTerminal(
      [
        "-c",
        "sleep 0.5; echo db-up; sleep 1",
        "db",
        "--ready",
        "log:db-up",
        "-c",
        "echo api-ran",
        "api",
        "--dep",
        "db",
      ],
      cwd,
    );

    expect(await run.exited()).toBe(0);
    expect(run.stdout()).toContain("[api] api-ran\n");
  });

  it("exits with the code of the first process that failed", async () => {
    const cwd = createFolder();
    const run = startWithNoTerminal(
      ["-c", "sleep 0.5; exit 2", "early", "-c", "sleep 1.5; exit 5", "late", "-c", "true", "ok"],
      cwd,
    );

    expect(await run.exited()).toBe(2);
  });

  it("with -k, stops every process when one exits and exits with its code", async () => {
    const cwd = createFolder();
    const run = startWithNoTerminal(
      ["-k", "-c", "sleep 1; exit 3", "failing", "-c", "sleep 30", "web"],
      cwd,
    );

    expect(await run.exited()).toBe(3);
    expect(run.stdout()).toContain("failing exited with code 3, so muxa stopped every process.");
    expect(runnerRuns(dekitBinaryPath(), rootOf(cwd))).toBe(false);
  });

  it("with -k, exits when a process ends before muxa watches the runner", async () => {
    const cwd = createFolder();
    const run = startWithNoTerminal(
      ["-k", "-c", "exit 3", "failing", "-c", "sleep 30", "web"],
      cwd,
    );

    expect(await run.exited()).toBe(3);
    expect(runnerRuns(dekitBinaryPath(), rootOf(cwd))).toBe(false);
  });

  it("stops the runner when the reader closes the pipe", async () => {
    const cwd = createFolder();
    const run = startWithNoTerminal(
      ["-c", "while true; do echo line; sleep 0.1; done", "web"],
      cwd,
    );
    await waitUntil(() => run.stdout().includes("line"), "web prints");

    run.proc.stdout.destroy();
    await run.exited();
    expect(runnerRuns(dekitBinaryPath(), rootOf(cwd))).toBe(false);
  });

  it("waits for the processes without log files", async () => {
    const cwd = createFolder();
    // A file in the place of the log folder, so muxa cannot write log files
    fs.mkdirSync(path.join(cwd, ".muxa"));
    fs.writeFileSync(path.join(cwd, ".muxa", "logs"), "");
    const run = startWithNoTerminal(["-c", "sleep 1; exit 2", "api"], cwd);

    expect(await run.exited()).toBe(2);
    expect(runnerRuns(dekitBinaryPath(), rootOf(cwd))).toBe(false);
  });

  it("stops the runner on SIGTERM", async () => {
    const cwd = createFolder();
    const run = startWithNoTerminal(["-c", "echo up; sleep 30", "web"], cwd);
    await waitUntil(() => run.stdout().includes("up"), "web prints");

    run.proc.kill("SIGTERM");
    await run.exited();
    expect(runnerRuns(dekitBinaryPath(), rootOf(cwd))).toBe(false);
  });
});
