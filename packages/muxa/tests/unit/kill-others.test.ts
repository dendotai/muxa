import { describe, expect, it } from "bun:test";
import { findEndedTask, forgetRunningTasks, reportEndedProcess } from "@/kill-others";
import type { RunnerTask } from "@/runner";

const task = (path: string, state: RunnerTask["state"], exitCode?: number): RunnerTask => ({
  path,
  state,
  spec: { label: path },
  ...(exitCode === undefined ? {} : { exit_code: exitCode }),
});

describe("findEndedTask", () => {
  it("finds a task that exited by itself", () => {
    const tasks = [task("web", "ready"), task("api", "exited", 3)];
    expect(findEndedTask(tasks, new Set())?.path).toBe("api");
  });

  it("leaves out a task that a stop made idle, and muxad's own task", () => {
    const tasks = [task("web", "idle"), task("@muxa/muxad", "exited", 1)];
    expect(findEndedTask(tasks, new Set())).toBeUndefined();
  });

  it("leaves out a task that had ended before -k, until it runs again", () => {
    const ignored = new Set(["api"]);
    expect(findEndedTask([task("api", "exited", 0)], ignored)).toBeUndefined();
    forgetRunningTasks([task("api", "running")], ignored);
    expect(findEndedTask([task("api", "exited", 0)], ignored)?.path).toBe("api");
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
