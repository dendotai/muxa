import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { cleanupFixture, createRootPackageWorkspace } from "@tests/helpers/fixture-helpers";
import { runMuxa } from "@tests/helpers/muxa-runner";
import { quit, runInTerminal } from "@tests/helpers/terminal-runner";
import { waitUntil } from "@tests/helpers/wait-until";
import { afterEach, describe, expect, it } from "vitest";
import { dekitBinaryPath } from "@/dekit";
import type { DekitTask } from "@/runner";

let toDelete: string[] = [];
afterEach(() => {
  toDelete.forEach(cleanupFixture);
  toDelete = [];
});

function createProject() {
  const cwd = fs.realpathSync(createRootPackageWorkspace({ muxa: { processListTitle: "dev" } }));
  toDelete.push(cwd);
  return cwd;
}

/** A runner in `.muxa/runners/<title>`, as a muxa there leaves it after Detach; a label gives `sleep 30` */
function startRunner(
  cwd: string,
  tasks: Record<string, string | Partial<DekitTask>>,
  title = "dev",
) {
  const root = path.join(cwd, ".muxa", "runners", title);
  fs.mkdirSync(root, { recursive: true });
  const specs = Object.fromEntries(
    Object.entries(tasks).map(([taskPath, task]) => [
      taskPath,
      typeof task === "string"
        ? { label: task, cmd: "sleep 30", cwd, autostart: true }
        : { label: taskPath, cmd: "sleep 30", cwd, autostart: true, ...task },
    ]),
  );
  fs.writeFileSync(path.join(root, "dekit.yaml"), JSON.stringify({ tasks: specs }));
  spawnSync(dekitBinaryPath(), ["-C", root, "up"]);
  return root;
}

/** The task's state, as `dekit ls --json` gives it */
const stateOf = (root: string, task: string): string | undefined => {
  const { stdout } = spawnSync(dekitBinaryPath(), ["-C", root, "ls", "--json"], {
    encoding: "utf8",
  });
  try {
    const { tasks } = JSON.parse(stdout) as { tasks: { path: string; state: string }[] };
    return tasks.find(({ path: taskPath }) => taskPath === task)?.state;
  } catch {
    return undefined;
  }
};

describe("muxa restart, stop, and start with no process to act on", () => {
  it("stop and exit 1 when no muxa runs in the directory", async () => {
    const cwd = createProject();
    const result = await runMuxa(["restart", "web"], { cwd });
    expect(result.code).toBe(1);
    expect(result.stderr).toBe(
      "Error: No muxa in this directory runs 'web'. Start it with muxa first.\n",
    );
  });
});

describe("muxa restart, stop, and start on a runner that runs", () => {
  it("stop, start, and restart the process of the name", async () => {
    const cwd = createProject();
    const root = startRunner(cwd, { api: "api", "my-web": "my web" });
    await waitUntil(() => stateOf(root, "my-web") === "ready", "my web runs");

    const stopped = await runMuxa(["stop", "my web"], { cwd });
    expect(stopped).toMatchObject({ code: 0, stdout: "Stopped my web\n", stderr: "" });
    expect(stateOf(root, "my-web")).toBe("idle");
    expect(stateOf(root, "api")).toBe("ready");

    const started = await runMuxa(["start", "my web"], { cwd });
    expect(started).toMatchObject({ code: 0, stdout: "Started my web\n", stderr: "" });
    expect(stateOf(root, "my-web")).toBe("ready");

    const restarted = await runMuxa(["restart", "my web"], { cwd });
    expect(restarted).toMatchObject({ code: 0, stdout: "Restarted my web\n", stderr: "" });
    expect(stateOf(root, "my-web")).toBe("ready");
  });

  it("print Stopped only once a process that takes 2 s to exit has exited", async () => {
    const cwd = createProject();
    const root = startRunner(cwd, {
      slow: { cmd: ["sh", "-c", "trap 'sleep 2; exit 0' TERM; while :; do sleep 0.1; done"] },
    });
    await waitUntil(() => stateOf(root, "slow") === "ready", "slow runs");

    const stopped = await runMuxa(["stop", "slow"], { cwd });
    expect(stopped).toMatchObject({ code: 0, stdout: "Stopped slow\n", stderr: "" });
    expect(stateOf(root, "slow")).toBe("idle");
  });

  it("print that a start waits for its dependency, then Started once the process runs", async () => {
    const cwd = createProject();
    const flag = path.join(cwd, "db-ready");
    const root = startRunner(cwd, {
      db: { ready: { file: flag } },
      api: { deps: ["db"] },
    });
    await waitUntil(() => stateOf(root, "db") === "running", "db runs");
    expect((await runMuxa(["stop", "api"], { cwd })).code).toBe(0);

    const ready = setTimeout(() => fs.writeFileSync(flag, ""), 2000);
    const started = await runMuxa(["start", "api"], { cwd });
    clearTimeout(ready);
    expect(started).toMatchObject({
      code: 0,
      stdout: "api waits for db\nStarted api\n",
      stderr: "",
    });
    expect(stateOf(root, "api")).toBe("ready");
  });

  it("fail a stop of a process that another one needs, which dekit starts again", async () => {
    const cwd = createProject();
    const root = startRunner(cwd, { db: {}, api: { deps: ["db"] } });
    await waitUntil(() => stateOf(root, "api") === "ready", "api runs");

    const stopped = await runMuxa(["stop", "db"], { cwd });
    expect(stopped).toMatchObject({
      code: 1,
      stdout: "",
      stderr: "Error: 'db' started again, because 'api' needs it.\n",
    });
  });

  it("take the second of two processes of one name as dekit numbers it", async () => {
    const cwd = createProject();
    const root = startRunner(cwd, { web: "web", web_2_: "web" });
    await waitUntil(() => stateOf(root, "web_2_") === "ready", "the second web runs");
    const result = await runMuxa(["stop", "web (2)"], { cwd });
    expect(result.code).toBe(0);
    await waitUntil(() => stateOf(root, "web_2_") === "idle", "the second web stops");
    expect(stateOf(root, "web")).toBe("ready");
  });
});

describe("muxa restart, stop, and start beside a muxa screen", () => {
  /** muxa runs `web`, which writes a line at each start */
  async function startMuxa(cwd: string) {
    const run = runInTerminal(["-c", "echo started; sleep 30", "web"], { cwd });
    await run.waitFor(/started/);
    return run;
  }
  const starts = (cwd: string) =>
    (fs.readFileSync(path.join(cwd, ".muxa", "logs", "web.log"), "utf8").match(/^started/gm) ?? [])
      .length;

  it("act on a process while its screen is open", async () => {
    const cwd = createProject();
    const run = await startMuxa(cwd);
    const root = path.join(cwd, ".muxa", "runners", "dev");

    expect((await runMuxa(["restart", "web"], { cwd })).code).toBe(0);
    await waitUntil(() => starts(cwd) === 2, "web starts again");
    expect((await runMuxa(["stop", "web"], { cwd })).code).toBe(0);
    await waitUntil(() => stateOf(root, "web") === "idle", "web stops");
    expect((await runMuxa(["start", "web"], { cwd })).code).toBe(0);
    await waitUntil(() => starts(cwd) === 3, "web starts");

    expect(await quit(run)).toBe(0);
  });

  it("act on a process that runs on after Detach", async () => {
    const cwd = createProject();
    const run = await startMuxa(cwd);
    const root = path.join(cwd, ".muxa", "runners", "dev");
    run.type("q");
    await run.waitFor(/Save and quit/);
    run.type("d");
    expect(await run.exited()).toBe(0);

    expect((await runMuxa(["restart", "web"], { cwd })).code).toBe(0);
    await waitUntil(() => starts(cwd) === 2, "web starts again");
    expect((await runMuxa(["stop", "web"], { cwd })).code).toBe(0);
    await waitUntil(() => stateOf(root, "web") === "idle", "web stops");
    expect((await runMuxa(["start", "web"], { cwd })).code).toBe(0);
    await waitUntil(() => starts(cwd) === 3, "web starts");
  });
});
