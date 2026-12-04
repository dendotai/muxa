import * as fs from "node:fs";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { cleanupFixture, deleteCreatedFolders } from "@tests/helpers/fixture-helpers";
import {
  createProject,
  KB,
  LINE,
  numbers,
  runProcesses,
  size,
  until,
  writeLog,
} from "@tests/helpers/log-size-limits";
import { quit, runInTerminal } from "@tests/helpers/terminal-runner";
import { waitUntil } from "@tests/helpers/wait-until";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(deleteCreatedFolders);

// Each run starts dekit, and muxa checks the sizes once per second
vi.setConfig({ testTimeout: 30000 });

describe("rotation of a log file", () => {
  it("brings no warning when the log folder is deleted during the run", async () => {
    const { cwd } = createProject();
    const run = runInTerminal(["-c", "echo hi", "web"], { cwd });
    await run.waitFor(/DOWN(?! \()/);
    cleanupFixture(path.join(cwd, ".muxa", "logs"));
    // Two checks of the sizes
    await sleep(2100);
    expect(await quit(run)).toBe(0);
    expect(run.output()).not.toContain("Warning");
  });

  it("that fails leaves the log file whole, and muxa warns when it quits", async () => {
    const { cwd, dir } = createProject({ maxSizePerProcess: "200KB" });
    fs.mkdirSync(path.join(dir, "web.log.1"));
    writeLog(path.join(dir, "web.log"), 100 * KB);
    writeLog(path.join(dir, "api.log"), 100 * KB);
    const run = await runProcesses(["web", "api"], { cwd });
    expect(size(path.join(dir, "web.log"))).toBeGreaterThan(100 * KB);
    expect(size(path.join(dir, "api.log"))).toBe(0);
    const warnings = run.output().match(/Warning: muxa cannot .*/g);
    expect(warnings).toHaveLength(1);
    expect(warnings?.[0]).toContain(
      "Warning: muxa cannot keep the log files in .muxa/logs under their size limits: ",
    );
  });

  it("that fails during the run brings the warning when muxa quits", async () => {
    const { cwd, dir } = createProject({ maxSizePerProcess: "200KB" });
    const file = path.join(dir, "web.log");
    const run = runInTerminal(["-c", `${until("go")}; ${numbers(1, 1100)}; sleep 30`, "web"], {
      cwd,
    });
    await run.waitFor(/web/);
    fs.mkdirSync(`${file}.1`);
    fs.writeFileSync(path.join(cwd, "go"), "");
    await waitUntil(() => (size(file) ?? 0) >= 1100 * LINE, "web writes");
    // Two checks of the sizes
    await sleep(2100);
    expect(await quit(run)).toBe(0);
    expect(size(file)).toBeGreaterThanOrEqual(1100 * LINE);
    expect(run.output().match(/Warning: muxa cannot .*/g)).toEqual([
      expect.stringContaining(
        "Warning: muxa cannot keep the log files in .muxa/logs under their size limits: ",
      ),
    ]);
  });
});
