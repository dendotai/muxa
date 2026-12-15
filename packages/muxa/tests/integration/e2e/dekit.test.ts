import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fixturesPath } from "@tests/helpers/constants";
import {
  cleanupFixture,
  createRootDir,
  createTempWorkspace,
  deleteCreatedDirs,
} from "@tests/helpers/fixture-helpers";
import { followLogs } from "@tests/helpers/follow-runner";
import { runMuxa } from "@tests/helpers/muxa-runner";
import { quit, runInTerminal } from "@tests/helpers/terminal-runner";
import { waitUntil } from "@tests/helpers/wait-until";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { dekitBinaryPath } from "@/dekit";
import { runnerAt } from "@/runner";

// A copy of the fixture: other test files run muxa in the shared one at the same time, and a
// runner started there would see their processes
const basicNpm = createTempWorkspace("muxa-basic-npm");
fs.cpSync(path.join(fixturesPath, "basic-npm"), basicNpm, { recursive: true });
afterAll(() => cleanupFixture(basicNpm));
afterEach(() => cleanupFixture(path.join(basicNpm, ".muxa")));
afterEach(deleteCreatedDirs);

// Each run starts dekit and waits for its screen, which takes longer than a test-mode run
vi.setConfig({ testTimeout: 15000 });

/** Two checks of muxad's screens, which it checks once per second */
const PAST_SCREEN_CHECK_MS = 2500;

/** The process that runs in the runner root and is not dekit: muxad, whose task has the root as its directory */
function muxadPid(root: string): number | undefined {
  const lsof = spawnSync("lsof", ["-a", "-d", "cwd", "-F", "pc", root], {
    encoding: "utf8",
  }).stdout;
  const pid = /^p(\d+)\nc(?!dekit$).*$/m.exec(lsof)?.[1];
  return pid === undefined ? undefined : Number(pid);
}

describe("muxa on dekit", () => {
  it("shows each named command, its output, and the process list title", async () => {
    const run = runInTerminal(
      ["-c", "echo hello-from-alpha", "alpha", "-c", "echo hello-from-beta", "beta"],
      { cwd: basicNpm },
    );
    await run.waitFor(/basic-npm-monorepo/);
    await run.waitFor(/alpha/);
    await run.waitFor(/beta/);
    await run.waitFor(/hello-from-alpha/);

    expect(await quit(run)).toBe(0);
  });

  it("runs a workspace script in its package directory", async () => {
    const run = runInTerminal(["-s", "packages/backend", "dev"], { cwd: basicNpm });
    await run.waitFor(/backend:dev/);
    await run.waitFor(/Backend running on port 3000/);

    expect(await quit(run)).toBe(0);
  });

  it("starts with Settings in dekit.yaml", async () => {
    const cwd = createRootDir({
      muxa: { mouseScrollSpeed: 1, processListTitle: "Dev stack" },
    });
    const run = runInTerminal(["echo hi"], { cwd });
    await run.waitFor(/Dev stack/);

    expect(await quit(run)).toBe(0);
  });

  it("exits 0 after a process failed", async () => {
    const run = runInTerminal(["-c", "exit 3", "failing"], { cwd: basicNpm });
    await run.waitFor(/failing\s+DOWN \(3\)/);

    expect(await quit(run)).toBe(0);
  });

  it("runs muxad hidden from the screen and from a plain dekit ls, and stops it with the runner", async () => {
    const cwd = createRootDir({ muxa: { processListTitle: "dev" } });
    const root = path.join(fs.realpathSync(cwd), ".muxa", "runners", "dev");
    const run = runInTerminal(["-c", "sleep 30", "web"], { cwd });
    await run.waitFor(/web/);
    await waitUntil(() => muxadPid(root) !== undefined, "dekit starts muxad", 5000);
    const pid = muxadPid(root) as number;
    const ls = (...target: string[]) =>
      spawnSync(dekitBinaryPath(), ["-C", root, "ls", ...target], { encoding: "utf8" }).stdout;

    expect(ls("@*/**")).toMatch(/^@muxa\/muxad\s+ready$/m);
    expect(ls()).not.toContain("muxad");
    expect(run.output()).not.toContain("muxad");

    expect(await quit(run)).toBe(0);
    expect(() => process.kill(pid, 0)).toThrow();
  });
});

describe("a second start in the same directory", () => {
  const startLines = (cwd: string) =>
    (
      fs
        .readFileSync(path.join(cwd, ".muxa", "logs", "web.log"), "utf8")
        .match(/=== muxa started/g) ?? []
    ).length;

  it("joins the runner of the first while its screen is open, and replaces a process after a yes", async () => {
    const cwd = createRootDir({ muxa: { processListTitle: "dev" } });
    const root = path.join(fs.realpathSync(cwd), ".muxa", "runners", "dev");
    const tasks = () =>
      (
        JSON.parse(
          spawnSync(dekitBinaryPath(), ["-C", root, "ls", "--json"], { encoding: "utf8" }).stdout,
        ) as { tasks: { path: string; state: string; spec: { cmd: string[] } }[] }
      ).tasks.map(({ path: task, state, spec }) => `${task} ${state} ${spec.cmd.join(" ")}`);

    const first = runInTerminal(["-c", "sleep 30", "web"], { cwd });
    await first.waitFor(/web/);

    const second = runInTerminal(["-c", "sleep 30", "web", "-c", "sleep 31", "api"], { cwd });
    await second.waitFor(/api/);
    await waitUntil(() => tasks().join() === "web ready sleep 30,api ready sleep 31", "api runs");
    // web ran on, so no start line came into its log file
    expect(startLines(cwd)).toBe(1);

    const third = runInTerminal(["-c", "sleep 32", "web"], { cwd });
    await third.waitFor(/Replace it with "sleep 32"\? \(y\/N\)/);
    third.type("y");
    await waitUntil(
      () => tasks().join() === "web ready sleep 32,api ready sleep 31",
      "web runs the new command",
    );
    expect(startLines(cwd)).toBe(2);
    expect(await quit(third)).toBe(0);
    // The quit stopped the runner, which closes every screen on it
    expect(await first.exited()).toBe(0);
    expect(await second.exited()).toBe(0);
  });

  it("opens the screen on the processes that d left running", async () => {
    const cwd = createRootDir({ muxa: { processListTitle: "dev" } });
    const root = path.join(fs.realpathSync(cwd), ".muxa", "runners", "dev");
    const first = runInTerminal(
      [
        "-c",
        "echo from-web; sleep 2; echo later-web; sleep 30",
        "web",
        "-c",
        "sleep 31",
        "api",
        "-c",
        "exit 0",
        "ended",
      ],
      { cwd },
    );
    await first.waitFor(/from-web/);
    await first.waitFor(/ended\s+DOWN(?! \()/);
    first.type("q");
    await first.waitFor(/Detach/);
    first.type("d");
    expect(await first.exited()).toBe(0);
    // ended exited before Detach, so muxa does not name it
    expect(first.output()).toContain("web and api keep running. Run muxa here to open them again.");
    expect(runnerAt(root).runs()).toBe(true);
    expect((await runMuxa(["logs", "web"], { cwd })).stdout).toContain("from-web");
    const follow = followLogs(["web", "-f"], cwd);
    await follow.waitFor("later-web");
    await follow.interrupt();

    const second = runInTerminal(
      ["-c", "echo from-web; sleep 2; echo later-web; sleep 30", "web"],
      { cwd },
    );
    await second.waitFor(/api/);
    await second.waitFor(/from-web/);
    // web ran on, so no start line came into its log file
    expect(startLines(cwd)).toBe(1);
    expect(await quit(second)).toBe(0);
    expect(runnerAt(root).runs()).toBe(false);
  });

  it("names a process that waits on its dependency among the ones d leaves running", async () => {
    const cwd = createRootDir({ muxa: { processListTitle: "dev" } });
    const root = path.join(fs.realpathSync(cwd), ".muxa", "runners", "dev");
    const run = runInTerminal(
      ["-c", "sleep 30", "db", "--ready", "file:never", "-c", "sleep 31", "api", "--dep", "db"],
      { cwd },
    );
    await run.waitFor(/api/);
    run.type("q");
    await run.waitFor(/Detach/);
    run.type("d");
    expect(await run.exited()).toBe(0);
    expect(run.output()).toContain("db and api keep running. Run muxa here to open them again.");
    await sleep(PAST_SCREEN_CHECK_MS);
    expect(runnerAt(root).runs()).toBe(true);
  });

  it("stops every process within a few seconds when its muxa is killed with no chance to clean up", async () => {
    const cwd = createRootDir({ muxa: { processListTitle: "dev" } });
    const root = path.join(fs.realpathSync(cwd), ".muxa", "runners", "dev");
    // A length no other test sleeps, so the check finds this process alone
    const run = runInTerminal(["-c", "sleep 348", "web"], { cwd });
    await run.waitFor(/web/);
    run.kill("SIGKILL");
    await waitUntil(() => !runnerAt(root).runs(), "the runner stops", 5000);
    await waitUntil(
      () => spawnSync("pgrep", ["-f", "^sleep 348$"]).status === 1,
      "the process stops",
      5000,
    );
  });

  it("keeps the runner while another screen shows it, when one screen's muxa is killed", async () => {
    const cwd = createRootDir({ muxa: { processListTitle: "dev" } });
    const root = path.join(fs.realpathSync(cwd), ".muxa", "runners", "dev");
    const first = runInTerminal(["-c", "sleep 30", "web"], { cwd });
    await first.waitFor(/web/);
    const second = runInTerminal(["-c", "sleep 30", "web"], { cwd });
    await second.waitFor(/web/);
    first.kill("SIGKILL");
    await sleep(PAST_SCREEN_CHECK_MS);
    expect(runnerAt(root).runs()).toBe(true);
    expect(await quit(second)).toBe(0);
  });

  it.each([
    { signal: "SIGHUP", when: "its terminal closes" },
    { signal: "SIGTERM", when: "it gets SIGTERM" },
  ] as const)("stops every process and resets the terminal when $when", async ({ signal }) => {
    const cwd = createRootDir({ muxa: { processListTitle: "dev" } });
    const root = path.join(fs.realpathSync(cwd), ".muxa", "runners", "dev");
    const run = runInTerminal(["-c", "sleep 30", "web"], { cwd });
    await run.waitFor(/web/);
    const before = run.rawOutput().length;
    run.kill(signal);
    expect(await run.exited()).toBe(0);
    const after = run.rawOutput().slice(before);
    // Mouse tracking off and the alternate screen left, else the shell prints each mouse move
    expect(after).toContain("\x1b[?1000l");
    expect(after).toContain("\x1b[?1049l");
    expect(run.output()).not.toContain("keep running");
    expect(runnerAt(root).runs()).toBe(false);
  });

  it.each([{ keys: ["q", "s"] }, { keys: ["Q"] }])(
    "stops every process after Save and quit by $keys",
    async ({ keys }) => {
      const cwd = createRootDir({ muxa: { processListTitle: "dev" } });
      const root = path.join(fs.realpathSync(cwd), ".muxa", "runners", "dev");
      const run = runInTerminal(["-c", "sleep 30", "web"], { cwd });
      await run.waitFor(/web/);
      for (const key of keys) {
        run.type(key);
        if (key === "q") await run.waitFor(/Save and quit/);
      }
      expect(await run.exited()).toBe(0);
      expect(run.output()).not.toContain("keep running");
      expect(runnerAt(root).runs()).toBe(false);
    },
  );

  it("starts its own processes and the saved ones after Save and quit", async () => {
    const cwd = createRootDir({ muxa: { processListTitle: "dev" } });
    // Lengths no other test sleeps. `dekit ls` shows a new command while the old one runs, so the
    // test looks at the processes themselves
    const runs = (seconds: number) => spawnSync("pgrep", ["-f", `^sleep ${seconds}$`]).status === 0;
    const first = runInTerminal(["-c", "sleep 3661", "web", "-c", "sleep 3662", "api"], { cwd });
    await waitUntil(() => runs(3661) && runs(3662), "web and api run", 5000);
    first.type("q");
    await first.waitFor(/Save and quit/);
    first.type("s");
    expect(await first.exited()).toBe(0);

    const second = runInTerminal(["-c", "sleep 3663", "web", "-c", "sleep 3664", "other"], { cwd });
    await waitUntil(() => runs(3664), "the new process runs", 5000);
    await waitUntil(() => runs(3663), "web runs its new command", 5000);
    await waitUntil(() => runs(3662), "the saved process runs", 5000);
    expect(runs(3661)).toBe(false);
    expect(second.output()).not.toContain("Replace it");
    expect(await quit(second)).toBe(0);
  });
});
