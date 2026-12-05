import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  cleanupFixture,
  createRootFolder,
  createRootPackageWorkspace,
  deleteCreatedFolders,
} from "@tests/helpers/fixture-helpers";
import { runMuxa } from "@tests/helpers/muxa-runner";
import { quit, runInTerminal } from "@tests/helpers/terminal-runner";
import { waitUntil } from "@tests/helpers/wait-until";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { dekitBinaryPath } from "@/dekit";
import { runnerRuns } from "@/runner";

afterEach(deleteCreatedFolders);

// Each run starts dekit and waits for its screen, which takes longer than a test-mode run
vi.setConfig({ testTimeout: 15000 });

describe("-k, --kill-others", () => {
  const rootOf = (cwd: string) => path.join(fs.realpathSync(cwd), ".muxa", "dev");

  // muxa running in another project on the same machine, whose runner outlives each test here
  const otherProject = createRootPackageWorkspace({ muxa: { processListTitle: "elsewhere" } });
  beforeAll(async () => {
    await runInTerminal(["-c", "sleep 120", "elsewhere"], { cwd: otherProject }).waitFor(
      /elsewhere/,
    );
  }, 15000);
  afterAll(() => cleanupFixture(otherProject));

  it("stops every process when one exits with an error, and exits with its code", async () => {
    const cwd = createRootFolder({ muxa: { processListTitle: "dev" } });
    const run = runInTerminal(["-k", "-c", "sleep 1; exit 3", "failing", "-c", "sleep 30", "web"], {
      cwd,
    });
    const root = rootOf(cwd);
    const step = (condition: () => boolean, what: string) =>
      waitUntil(condition, what).catch((error: Error) => {
        throw new Error(`${error.message}. Output:\n${run.output()}`);
      });

    // Each step waits for its own state, so a slow or failed step names itself with muxa's output
    await run.waitFor(/web/);
    await step(
      () => fs.existsSync(path.join(root, "kill-others-ended.json")),
      "muxad records that failing ended",
    );
    await step(() => !runnerRuns(dekitBinaryPath(), root), "muxad stops the runner");
    expect(await run.exited(), run.output()).toBe(3);
    expect(run.output()).toContain("failing exited with code 3, so muxa stopped every process.");
  }, 30000);

  it("exits with 128 plus the number of the signal that stopped a process", async () => {
    const cwd = createRootFolder({ muxa: { processListTitle: "dev" } });
    const run = runInTerminal(["-k", "-c", "sleep 1; kill -9 $$", "web", "-c", "sleep 30", "api"], {
      cwd,
    });

    expect(await run.exited(10000), run.output()).toBe(137);
    expect(run.output()).toContain("web stopped on SIGKILL, so muxa stopped every process.");
  });

  it("leaves running a process that had ended before a second start turned it on", async () => {
    const cwd = createRootFolder({ muxa: { processListTitle: "dev" } });
    const first = runInTerminal(["-c", "exit 0", "ended", "-c", "sleep 30", "web"], { cwd });
    await first.waitFor(/ended\s+DOWN(?! \()/);

    const second = runInTerminal(["-k", "-c", "sleep 31", "api"], { cwd });
    await second.waitFor(/api/);
    // Longer than muxad's cap of one check per second
    await sleep(1500);
    expect(runnerRuns(dekitBinaryPath(), rootOf(cwd))).toBe(true);
    expect(await quit(second)).toBe(0);
    expect(await first.exited()).toBe(0);
  });

  it("stops every process when one exits with code 0", async () => {
    const cwd = createRootFolder({ muxa: { processListTitle: "dev" } });
    const run = runInTerminal(["-k", "sleep 1", "sleep 30"], { cwd });

    expect(await run.exited(10000), run.output()).toBe(0);
    expect(run.output()).toContain("sleep 1 exited with code 0, so muxa stopped every process.");
    expect(runnerRuns(dekitBinaryPath(), rootOf(cwd))).toBe(false);
  });

  it("stops every process without log files", async () => {
    const cwd = createRootFolder({ muxa: { processListTitle: "dev" } });
    // A file in the place of the log folder, so muxa cannot write log files
    fs.mkdirSync(path.join(cwd, ".muxa"));
    fs.writeFileSync(path.join(cwd, ".muxa", "logs"), "");
    const run = runInTerminal(["-k", "-c", "sleep 1; exit 4", "failing", "-c", "sleep 30", "web"], {
      cwd,
    });
    await run.waitFor(/Continue without log files\? \(y\/N\)/);
    run.type("y");

    expect(await run.exited(10000), run.output()).toBe(4);
    expect(runnerRuns(dekitBinaryPath(), rootOf(cwd))).toBe(false);
  });

  it("keeps the other processes running after muxa stop", async () => {
    const cwd = createRootFolder({ muxa: { processListTitle: "dev" } });
    const run = runInTerminal(["-k", "-c", "sleep 30", "web", "-c", "sleep 31", "api"], { cwd });
    await run.waitFor(/api/);

    expect((await runMuxa(["stop", "web"], { cwd })).code).toBe(0);
    const webState = () =>
      spawnSync(dekitBinaryPath(), ["-C", rootOf(cwd), "ls", "web"], { encoding: "utf8" }).stdout;
    await waitUntil(() => /^web\s+idle$/m.test(webState()), "web stops");
    // Longer than muxad's cap of one check per second
    await sleep(1500);
    expect(runnerRuns(dekitBinaryPath(), rootOf(cwd))).toBe(true);
    expect(await quit(run)).toBe(0);
  });

  it("stops every process after Detach", async () => {
    const cwd = createRootFolder({ muxa: { processListTitle: "dev" } });
    const run = runInTerminal(["-k", "-c", "sleep 3", "short", "-c", "sleep 30", "web"], { cwd });
    await run.waitFor(/web/);
    run.type("q");
    await run.waitFor(/Detach/);
    run.type("d");
    expect(await run.exited(), run.output()).toBe(0);

    await waitUntil(() => !runnerRuns(dekitBinaryPath(), rootOf(cwd)), "muxad stops the runner");
  });
});
