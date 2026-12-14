import * as fs from "node:fs";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fakeRunner } from "@tests/helpers/fake-runner";
import { createRootDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { lsJson, scriptedDekit } from "@tests/helpers/scripted-dekit";
import { afterEach, describe, expect, it } from "vitest";
import { controlAndWait, findControlTarget } from "@/processes";
import type { RunnerProcess, TaskState } from "@/runner";

afterEach(deleteCreatedDirs);

/** A directory with a runner root under each title, as after a start */
const dirRunning = (...titles: string[]) => {
  const cwd = createRootDir();
  for (const title of titles.length > 0 ? titles : ["dev"]) {
    fs.mkdirSync(path.join(cwd, ".muxa", "runners", title), { recursive: true });
    fs.writeFileSync(path.join(cwd, ".muxa", "runners", title, "dekit.yaml"), "");
  }
  return cwd;
};

const web = (taskPath = "web") => ({
  path: taskPath,
  state: "ready",
  live: true,
  spec: { label: "web" },
});

describe("findControlTarget", () => {
  it("names the running processes when none has the name", () => {
    const dekit = scriptedDekit({
      read: () =>
        lsJson(
          { path: "web", state: "ready", spec: { label: "web" } },
          { path: "db", state: "ready", spec: { label: "db *", tags: ["added-dependency"] } },
        ),
    });
    expect(() => findControlTarget(dirRunning(), dekit, "api")).toThrow(
      "No muxa in this directory runs 'api'. Start it with muxa first.\nRunning processes: web, db",
    );
  });

  it("stops on a name that two runners of the directory have", () => {
    const dekit = scriptedDekit({ read: () => lsJson(web()) });
    expect(() => findControlTarget(dirRunning("first", "second"), dekit, "web")).toThrow(
      "'web' runs in 2 muxa sessions in this directory. Quit all but one, then run the command again.",
    );
  });

  it("stops on a name that two processes of one runner have", () => {
    const dekit = scriptedDekit({ read: () => lsJson(web(), web("web_2_")) });
    expect(() => findControlTarget(dirRunning(), dekit, "web")).toThrow(
      "2 processes are named 'web'. Start each with its own name.",
    );
  });

  it("finds an added dependency by its name without the ` *`", () => {
    const dekit = scriptedDekit({
      read: () =>
        lsJson({ path: "db", state: "ready", spec: { label: "db *", tags: ["added-dependency"] } }),
    });
    expect(findControlTarget(dirRunning(), dekit, "db").taskPath).toBe("db");
  });
});

describe("controlAndWait", () => {
  const runnerProcess = (
    taskPath: string,
    state: TaskState,
    more: Partial<RunnerProcess> = {},
  ): RunnerProcess => ({
    taskPath,
    name: taskPath,
    state,
    live: !["idle", "exited", "done"].includes(state),
    ...more,
  });

  /** The wait, with what it printed and whether it ended, read after each event */
  function waitFor(
    verb: "restart" | "stop" | "start",
    taskPath: string,
    { limitMs = 5000, failControl }: { limitMs?: number; failControl?: string } = {},
  ) {
    const runner = fakeRunner({
      onControl: () => {
        if (failControl) throw new Error(failControl);
      },
    });
    const waiting: string[][] = [];
    let outcome: "pending" | "done" | Error = "pending";
    controlAndWait(runner, verb, taskPath, {
      name: taskPath,
      limitMs,
      onWaiting: (deps) => waiting.push(deps),
    }).then(
      () => {
        outcome = "done";
      },
      (error: Error) => {
        outcome = error;
      },
    );
    const settled = async () => {
      await new Promise((resolve) => setImmediate(resolve));
      return outcome;
    };
    return { runner, waiting, settled };
  }

  it("sends the command only once the watch has the processes", async () => {
    const { runner, settled } = waitFor("start", "api");
    expect(runner.commands).toEqual([]);
    runner.send(runnerProcess("api", "exited", { live: false }));
    expect(runner.commands).toEqual(["start api"]);
    expect(await settled()).toBe("pending");
  });

  it("start: ends once the process starts, not on the exit of its last run", async () => {
    const { runner, settled } = waitFor("start", "api");
    runner.send(runnerProcess("api", "exited"), runnerProcess("web", "ready"));
    runner.send(runnerProcess("api", "exited"), runnerProcess("web", "stopping"));
    expect(await settled()).toBe("pending");
    runner.send(runnerProcess("api", "starting"), runnerProcess("web", "stopping"));
    expect(await settled()).toBe("done");
    expect(runner.closed).toBe(true);
  });

  it("start: ends at once for a process that runs", async () => {
    const { runner, settled } = waitFor("start", "api");
    runner.send(runnerProcess("api", "ready"));
    expect(await settled()).toBe("done");
  });

  it("start: names the dependencies that hold the process back, once", async () => {
    const { runner, waiting, settled } = waitFor("start", "api");
    const api = (state: TaskState) =>
      runnerProcess("api", state, { live: true, deps: ["db", "cache"] });
    runner.send(api("idle"), runnerProcess("db", "running"), runnerProcess("cache", "ready"));
    runner.send(api("idle"), runnerProcess("db", "running"), runnerProcess("cache", "ready"));
    runner.send(api("idle"), runnerProcess("db", "running"), runnerProcess("cache", "ready"));
    expect(waiting).toEqual([["db"]]);
    expect(await settled()).toBe("pending");
    runner.send(api("starting"), runnerProcess("db", "ready"), runnerProcess("cache", "ready"));
    expect(await settled()).toBe("done");
  });

  it("start: fails at the limit, with the dependency that holds the process back", async () => {
    const { runner, settled } = waitFor("start", "api", { limitMs: 50 });
    const api = runnerProcess("api", "idle", { live: true, deps: ["db"] });
    runner.send(api, runnerProcess("db", "running"));
    runner.send(api, runnerProcess("db", "running"));
    await sleep(80);
    expect(await settled()).toEqual(
      new Error("'api' did not start within 0.05 s, because it waits for 'db'."),
    );
    expect(runner.closed).toBe(true);
  });

  it("stop: ends once the process is down, not while it stops", async () => {
    const { runner, settled } = waitFor("stop", "api");
    runner.send(runnerProcess("api", "ready"));
    // dekit marks a process that a stop unpinned as not live while it stops
    runner.send(runnerProcess("api", "stopping", { live: false }));
    expect(await settled()).toBe("pending");
    runner.send(runnerProcess("api", "idle"));
    expect(await settled()).toBe("done");
  });

  it("stop: ends at once for a process that does not run", async () => {
    const { runner, settled } = waitFor("stop", "api");
    runner.send(runnerProcess("api", "exited"));
    expect(await settled()).toBe("done");
  });

  it("stop: fails when the process starts again for one that needs it", async () => {
    const { runner, settled } = waitFor("stop", "db");
    const api = runnerProcess("api", "ready", { deps: ["db"] });
    runner.send(runnerProcess("db", "ready"), api);
    runner.send(runnerProcess("db", "stopping"), api);
    runner.send(runnerProcess("db", "starting"), api);
    expect(await settled()).toEqual(new Error("'db' started again, because 'api' needs it."));
  });

  it("stop: fails at the limit", async () => {
    const { runner, settled } = waitFor("stop", "api", { limitMs: 50 });
    runner.send(runnerProcess("api", "ready"));
    runner.send(runnerProcess("api", "stopping"));
    await sleep(80);
    expect(await settled()).toEqual(new Error("'api' did not stop within 0.05 s."));
  });

  it("restart: ends once the new run starts, not on the old one", async () => {
    const { runner, settled } = waitFor("restart", "api");
    runner.send(runnerProcess("api", "ready"), runnerProcess("web", "ready"));
    runner.send(runnerProcess("api", "ready"), runnerProcess("web", "stopping"));
    expect(await settled()).toBe("pending");
    runner.send(runnerProcess("api", "stopping"), runnerProcess("web", "stopping"));
    runner.send(runnerProcess("api", "starting"), runnerProcess("web", "stopping"));
    expect(await settled()).toBe("done");
  });

  it("restart: ends once a process that did not run starts", async () => {
    const { runner, settled } = waitFor("restart", "api");
    runner.send(runnerProcess("api", "idle"));
    runner.send(runnerProcess("api", "starting"));
    expect(await settled()).toBe("done");
  });

  it("restart: ends once a job that ended starts again", async () => {
    const { runner, settled } = waitFor("restart", "migrate");
    // What dekit 0.11.0 sends: no idle between the end of the last run and the new one
    runner.send(runnerProcess("migrate", "done"));
    runner.send(runnerProcess("migrate", "starting"));
    expect(await settled()).toBe("done");
  });

  it("start: names the dependency at once when the process waits already", async () => {
    const { runner, waiting, settled } = waitFor("start", "api");
    runner.send(
      runnerProcess("api", "idle", { live: true, deps: ["db"] }),
      runnerProcess("db", "running"),
    );
    expect(waiting).toEqual([["db"]]);
    expect(await settled()).toBe("pending");
  });

  it("fails with dekit's error when dekit does not answer the command", async () => {
    const { runner, settled } = waitFor("restart", "web", { failControl: "Error: socket closed" });
    runner.send(runnerProcess("web", "ready"));
    expect(await settled()).toEqual(
      new Error("muxa cannot reach the muxa that runs 'web': Error: socket closed"),
    );
    expect(runner.closed).toBe(true);
  });

  it("fails when the runner refuses the watch", async () => {
    const { runner, settled } = waitFor("stop", "web");
    runner.refuse("dekit version");
    expect(await settled()).toEqual(
      new Error("muxa cannot reach the muxa that runs 'web': dekit version"),
    );
  });

  it("fails as unreachable, with no command sent, when the watch gets no processes in time", async () => {
    const { runner, settled } = waitFor("stop", "web", { limitMs: 50 });
    await sleep(80);
    expect(await settled()).toEqual(new Error("muxa cannot reach the muxa that runs 'web'."));
    expect(runner.commands).toEqual([]);
  });

  it("fails with no command sent when the runner no longer has the process", async () => {
    const { runner, settled } = waitFor("start", "web");
    runner.send(runnerProcess("api", "ready"));
    expect(await settled()).toEqual(
      new Error("No muxa in this directory runs 'web'. Start it with muxa first."),
    );
    expect(runner.commands).toEqual([]);
  });
});
