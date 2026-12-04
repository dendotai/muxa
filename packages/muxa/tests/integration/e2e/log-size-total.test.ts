import * as fs from "node:fs";
import * as path from "node:path";
import { createPackageJson, deleteCreatedFolders } from "@tests/helpers/fixture-helpers";
import {
  createHome,
  createProject,
  KB,
  LINE,
  MB,
  numbers,
  read,
  runProcesses,
  START_LINE,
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

describe("total size of the log files", () => {
  // In KB, with the age that orders the logs of processes the run does not start
  const before = {
    "gone.log.1": [10, 3],
    "past.log": [30, 2],
    "gone.log": [20, 1],
    "web.log.1": [50, 0],
    "web.log": [40, 0],
    "api.log.1": [60, 0],
    "api.log": [15, 0],
  } as const;

  it.each([
    ["226KB", []],
    ["220KB", ["gone.log.1"]],
    ["200KB", ["gone.log.1", "past.log"]],
    ["180KB", ["gone.log.1", "past.log", "gone.log"]],
    ["150KB", ["gone.log.1", "past.log", "gone.log", "web.log.1"]],
    ["100KB", ["gone.log.1", "past.log", "gone.log", "web.log.1", "api.log.1"]],
  ])("stays under %s by freeing %p", async (maxSizeTotal, freed) => {
    const { cwd, dir } = createProject({ maxSizeTotal });
    for (const [file, [kilobytes, age]] of Object.entries(before)) {
      writeLog(path.join(dir, file), kilobytes * KB, age);
    }
    await runProcesses(["web", "api"], { cwd });
    const nowFreed = Object.keys(before).filter((file) => !size(path.join(dir, file)));
    expect(nowFreed).toEqual(freed);
    expect(
      fs
        .readdirSync(dir)
        .filter((file) => file.endsWith(".1"))
        .sort(),
    ).toEqual(["api.log.1", "gone.log.1", "web.log.1"].filter((file) => !freed.includes(file)));
  });

  it("empties the largest current log when only current logs are left", async () => {
    const { cwd, dir } = createProject({ maxSizeTotal: "50KB" });
    for (const [file, kilobytes] of [
      ["a.log", 20],
      ["b.log", 22],
      ["c.log", 20],
    ] as const) {
      writeLog(path.join(dir, file), kilobytes * KB);
    }
    await runProcesses(["a", "b", "c"], { cwd });
    expect(size(path.join(dir, "a.log"))).toBeGreaterThan(20 * KB);
    expect(size(path.join(dir, "b.log"))).toBe(0);
    expect(size(path.join(dir, "c.log"))).toBeGreaterThan(20 * KB);
  });

  it("is 500 MB in a project, when no Setting sets it", async () => {
    const { cwd, dir } = createProject();
    writeLog(path.join(dir, "old.log"), 300 * MB, 2);
    writeLog(path.join(dir, "past.log"), 199 * MB, 1);
    await runProcesses(["web"], { cwd });
    expect(size(path.join(dir, "old.log"))).toBe(300 * MB);
    writeLog(path.join(dir, "more.log"), 1 * MB);
    await runProcesses(["web"], { cwd });
    expect(size(path.join(dir, "old.log"))).toBe(0);
    expect(size(path.join(dir, "past.log"))).toBe(199 * MB);
  });

  it("is 200 MB in all folders with no package.json together, when no Setting sets it", async () => {
    const { cwd, logs, env } = createHome();
    const other = path.join(logs, "another_folder");
    writeLog(path.join(other, "web.log"), 199 * MB, 1);
    await runProcesses(["web"], { cwd, env });
    expect(size(path.join(other, "web.log"))).toBe(199 * MB);
    writeLog(path.join(other, "api.log"), 1 * MB);
    await runProcesses(["web"], { cwd, env });
    expect(size(path.join(other, "web.log"))).toBe(0);
    expect(size(path.join(other, "api.log"))).toBe(1 * MB);
  });

  it("comes from settings.json in a folder with no package.json", async () => {
    const { cwd, logs, env } = createHome({ logs: { maxSizeTotal: "100KB" } });
    writeLog(path.join(logs, "another_folder", "web.log"), 100 * KB, 1);
    await runProcesses(["web"], { cwd, env });
    expect(size(path.join(logs, "another_folder", "web.log"))).toBe(0);
  });

  it("counts only log files, and follows no link", async () => {
    const { cwd, dir } = createProject({ maxSizeTotal: "100KB" });
    writeLog(path.join(dir, "notes.txt"), 200 * KB);
    writeLog(path.join(cwd, "mine.log"), 200 * KB);
    fs.symlinkSync(path.join(cwd, "mine.log"), path.join(dir, "link.log"));
    writeLog(path.join(dir, "old.log"), 50 * KB, 1);
    await runProcesses(["web", "link"], { cwd });
    expect(size(path.join(dir, "old.log"))).toBe(50 * KB);
    expect(size(path.join(dir, "notes.txt"))).toBe(200 * KB);
    expect(size(path.join(cwd, "mine.log"))).toBeGreaterThan(200 * KB);
  });

  it("frees only as much as needed beside a file and a folder that muxa cannot change", async () => {
    const { cwd, logs, env } = createHome({ logs: { maxSizeTotal: "100KB" } });
    const locked = path.join(logs, "locked_folder");
    writeLog(path.join(logs, "another_folder", "locked.log"), 200 * KB, 3);
    writeLog(path.join(logs, "another_folder", "old.log"), 60 * KB, 2);
    writeLog(path.join(logs, "another_folder", "past.log"), 60 * KB, 1);
    writeLog(path.join(locked, "web.log"), 200 * KB, 4);
    fs.chmodSync(path.join(logs, "another_folder", "locked.log"), 0o444);
    fs.chmodSync(locked, 0o000);
    const run = await runProcesses(["web"], { cwd, env });
    fs.chmodSync(locked, 0o755);
    expect(size(path.join(logs, "another_folder", "old.log"))).toBe(0);
    expect(size(path.join(logs, "another_folder", "past.log"))).toBe(60 * KB);
    expect(run.output()).toContain("under their size limits: EACCES");
  });

  it.skipIf(process.platform !== "darwin")(
    "counts the files of a process whose name differs in case as its own",
    async () => {
      const { cwd, dir } = createProject({ maxSizeTotal: "200KB" });
      writeLog(path.join(dir, "Web.log"), 60 * KB);
      writeLog(path.join(dir, "web.log.1"), 70 * KB);
      writeLog(path.join(dir, "api.log"), 5 * KB);
      writeLog(path.join(dir, "api.log.1"), 80 * KB);
      await runProcesses(["web", "api"], { cwd });
      expect(size(path.join(dir, "web.log.1"))).toBeUndefined();
      expect(size(path.join(dir, "api.log.1"))).toBe(80 * KB);
    },
  );

  // Two muxa runs in one folder share one runner, and the second one's tasks replace the first one's until #87
  it.skip("frees the .log.1 files of the run before the log of another run that is open", async () => {
    const { cwd, dir } = createProject();
    const file = path.join(dir, "other.log");
    const other = runInTerminal(["-c", `${numbers(1, 450)}; ${until("go")}; echo after`, "other"], {
      cwd,
    });
    await waitUntil(() => (size(file) ?? 0) >= 450 * LINE + START_LINE, "other writes");
    const written = read(file);
    createPackageJson(cwd, ".", "root", { muxa: { logs: { maxSizeTotal: "100KB" } } });
    writeLog(path.join(dir, "web.log"), 20 * KB);
    writeLog(path.join(dir, "web.log.1"), 45 * KB);
    await runProcesses(["web"], { cwd });
    expect(size(path.join(dir, "web.log.1"))).toBeUndefined();
    fs.writeFileSync(path.join(cwd, "go"), "");
    await waitUntil(() => (size(file) ?? 0) > written.length, "other writes on");
    expect(await quit(other)).toBe(0);
    expect(read(file)).toBe(`${written}after\r\n`);
  });

  it("empties first the log of a process that the runner does not run", async () => {
    const { cwd, dir } = createProject({ maxSizeTotal: "100KB" });
    writeLog(path.join(dir, "other.log"), 60 * KB);
    writeLog(path.join(dir, "web.log.1"), 20 * KB);
    // The total comes over the limit only after the first check
    const run = runInTerminal(["-c", `sleep 1.5; ${numbers(1, 300)}`, "web"], { cwd });
    await waitUntil(() => size(path.join(dir, "other.log")) === 0, "muxa frees the log");
    expect(await quit(run)).toBe(0);
    expect(size(path.join(dir, "web.log.1"))).toBe(20 * KB);
  });

  it("frees a copy that a killed muxa left", async () => {
    const { cwd, dir } = createProject({ maxSizeTotal: "100KB" });
    writeLog(path.join(dir, "old.log.1.tmp"), 60 * KB, 1);
    writeLog(path.join(dir, "web.log"), 49 * KB);
    await runProcesses(["web"], { cwd });
    expect(fs.existsSync(path.join(dir, "old.log.1.tmp"))).toBe(false);
  });
});
