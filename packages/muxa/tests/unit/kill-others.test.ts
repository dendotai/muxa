import { describe, expect, it } from "vitest";
import { findEndedTask, forgetRunningTasks, reportEndedProcess } from "@/kill-others";
import type { RunnerProcess } from "@/runner";

/** A process of the runner; with an exit code, it exited by itself */
const task = (taskPath: string, exitCode?: number): RunnerProcess => ({
  taskPath,
  name: taskPath,
  live: exitCode === undefined,
  ...(exitCode === undefined ? {} : { exit: { code: exitCode, signal: null } }),
});

describe("findEndedTask", () => {
  it("finds a task that exited by itself", () => {
    const tasks = [task("web"), task("api", 3)];
    expect(findEndedTask(tasks, new Set())?.taskPath).toBe("api");
  });

  it("leaves out a task that a stop made idle", () => {
    expect(findEndedTask([{ ...task("web"), live: false }], new Set())).toBeUndefined();
  });

  it("leaves out a task that had ended before -k, until it runs again", () => {
    const ignored = new Set(["api"]);
    expect(findEndedTask([task("api", 0)], ignored)).toBeUndefined();
    forgetRunningTasks([task("api")], ignored);
    expect(findEndedTask([task("api", 0)], ignored)?.taskPath).toBe("api");
  });
});

describe("reportEndedProcess", () => {
  it("names the exit code and exits with it", () => {
    expect(reportEndedProcess({ name: "e2e", exitCode: 3, signal: null })).toEqual({
      message: "e2e exited with code 3, so muxa stopped every process.",
      code: 3,
    });
  });

  it("names the signal and exits with 128 plus its number, as a shell does", () => {
    expect(reportEndedProcess({ name: "web", exitCode: null, signal: 9 })).toEqual({
      message: "web stopped on SIGKILL, so muxa stopped every process.",
      code: 137,
    });
  });

  it("names a signal this OS does not know by its number", () => {
    expect(reportEndedProcess({ name: "web", exitCode: null, signal: 99 })).toEqual({
      message: "web stopped on signal 99, so muxa stopped every process.",
      code: 227,
    });
  });
});
