import * as fs from "node:fs";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createRootDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { quit, runInTerminal, type TerminalRun } from "@tests/helpers/terminal-runner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runnerAt } from "@/runner";

afterEach(deleteCreatedDirs);

// Each run starts dekit and waits for its screen, which takes longer than a test-mode run
vi.setConfig({ testTimeout: 20000 });

/** muxad looks for closed screens once per second */
const PAST_SCREEN_CHECK_MS = 2500;

const project = () => {
  const cwd = createRootDir({ muxa: { processListTitle: "dev" } });
  return { cwd, root: path.join(fs.realpathSync(cwd), ".muxa", "runners", "dev") };
};

const detach = async (run: TerminalRun) => {
  run.type("q");
  await run.waitFor(/Detach/);
  run.type("d");
  expect(await run.exited()).toBe(0);
};

describe("muxa with no arguments", () => {
  it("opens the screen of the processes that Detach left running, and starts nothing", async () => {
    const { cwd, root } = project();
    const first = runInTerminal(["-c", "echo from-web; sleep 41", "web"], { cwd });
    await first.waitFor(/from-web/);
    await detach(first);
    const before = runnerAt(root).processes();

    const second = runInTerminal([], { cwd });
    await second.waitFor(/from-web/);
    expect(second.output()).not.toContain("Usage:");
    expect(runnerAt(root).processes()).toEqual(before);

    await detach(second);
    expect(second.output()).toContain("web keeps running. Run muxa here to open them again.");
    await sleep(PAST_SCREEN_CHECK_MS);
    expect(runnerAt(root).runs()).toBe(true);

    const third = runInTerminal([], { cwd });
    await third.waitFor(/from-web/);
    expect(await quit(third)).toBe(0);
    expect(runnerAt(root).runs()).toBe(false);
  });

  it("counts as a screen: a kill of the other one stops no process", async () => {
    const { cwd, root } = project();
    const first = runInTerminal(["-c", "echo from-web; sleep 42", "web"], { cwd });
    await first.waitFor(/from-web/);
    const second = runInTerminal([], { cwd });
    await second.waitFor(/from-web/);
    first.kill("SIGKILL");
    await sleep(PAST_SCREEN_CHECK_MS);
    expect(runnerAt(root).runs()).toBe(true);
    expect(await quit(second)).toBe(0);
    expect(runnerAt(root).runs()).toBe(false);
  });

  it("keeps the -k of the last start, and exits with the code of the process that ended", async () => {
    const { cwd } = project();
    const first = runInTerminal(
      ["-k", "-c", "sleep 43", "web", "-c", "while [ ! -f go ]; do sleep 0.1; done; exit 7", "job"],
      { cwd },
    );
    await first.waitFor(/job/);
    await detach(first);
    const second = runInTerminal([], { cwd });
    await second.waitFor(/job/);
    fs.writeFileSync(path.join(cwd, "go"), "");
    expect(await second.exited(10_000)).toBe(7);
    expect(second.output()).toContain("job exited with code 7, so muxa stopped every process.");
  });

  it("prints the help where no process runs", async () => {
    const { cwd } = project();
    const run = runInTerminal([], { cwd });
    expect(await run.exited()).toBe(0);
    expect(run.output()).toContain("Usage:");
  });

  it("prints the help inside a process that muxa runs", async () => {
    const { cwd } = project();
    const first = runInTerminal(["-c", "echo from-web; sleep 44", "web"], { cwd });
    await first.waitFor(/from-web/);
    const inside = runInTerminal([], { cwd, env: { MUXA_RUNNING: "1" } });
    expect(await inside.exited()).toBe(0);
    expect(inside.output()).toContain("Usage:");
    expect(await quit(first)).toBe(0);
  });
});
