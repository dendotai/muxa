import * as fs from "node:fs";
import * as path from "node:path";
import { recordedContext } from "@tests/helpers/command-context";
import { createRootDir, createTempDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runClean } from "@/clean";

let state: string;
beforeEach(() => {
  state = createTempDir("muxa-state");
  vi.stubEnv("XDG_STATE_HOME", state);
});
afterEach(() => {
  deleteCreatedDirs();
  vi.unstubAllEnvs();
});

const listFile = () => path.join(state, "muxa", "log-directories");

/** A project with log files in `.muxa/logs`, listed in the log directory list */
function projectWithLogs(files: Record<string, string>) {
  const cwd = createRootDir();
  const logDir = path.join(cwd, ".muxa", "logs");
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(path.join(cwd, ".muxa", ".gitignore"), "*\n");
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(logDir, name), content);
  }
  fs.mkdirSync(path.dirname(listFile()), { recursive: true });
  fs.appendFileSync(listFile(), `${logDir}\n`);
  return { cwd, logDir };
}

describe("muxa clean", () => {
  it("deletes the log files of every listed directory after -y, and keeps other files", async () => {
    const { cwd, logDir } = projectWithLogs({
      "web.log": "x".repeat(100),
      "web.log.1": "x".repeat(50),
      "web.log.1.tmp": "x".repeat(10),
      "processes.json": "[]",
    });
    const context = recordedContext(cwd);

    expect(await runClean(context, true)).toBe(0);

    expect(context.lines).toEqual([`log: 160 B  ${logDir}`, "log: Deleted 160 B of log files."]);
    expect(fs.readdirSync(logDir)).toEqual(["processes.json"]);
    expect(fs.existsSync(path.join(cwd, ".muxa", ".gitignore"))).toBe(true);
  });

  it("lists each directory with its size, and drops a directory that no longer exists", async () => {
    const first = projectWithLogs({ "web.log": "x".repeat(2048) });
    fs.appendFileSync(listFile(), "/no/such/directory\n");
    const second = projectWithLogs({ "api.log": "x".repeat(3) });
    const context = recordedContext(first.cwd);

    expect(await runClean(context, true)).toBe(0);

    expect(context.lines).toEqual([
      `log: 2.0 KB  ${first.logDir}`,
      `log:    3 B  ${second.logDir}`,
      "log: Deleted 2.0 KB of log files.",
    ]);
    expect(fs.readFileSync(listFile(), "utf8")).toBe(`${first.logDir}\n${second.logDir}\n`);
  });

  it("says so when no directory has log files", async () => {
    const context = recordedContext(createRootDir());
    expect(await runClean(context, true)).toBe(0);
    expect(context.lines).toEqual(["log: No log files to delete."]);
  });

  it("asks before it deletes, deletes on a yes, and keeps the files and returns 1 on a no", async () => {
    const { cwd, logDir } = projectWithLogs({ "web.log": "hi" });

    const kept = recordedContext(cwd, { answers: [false] });
    expect(await runClean(kept, false)).toBe(1);
    expect(kept.lines).toEqual([`log: 2 B  ${logDir}`, "ask: Delete 2 B of log files? (y/N)"]);
    expect(fs.readdirSync(logDir)).toEqual(["web.log"]);

    expect(await runClean(recordedContext(cwd, { answers: [true] }), false)).toBe(0);
    expect(fs.readdirSync(logDir)).toEqual([]);
  });

  it("deletes nothing with no terminal on its input and no -y", async () => {
    const { cwd, logDir } = projectWithLogs({ "web.log": "hi" });
    const context = recordedContext(cwd, { interactive: false });

    await expect(runClean(context, false)).rejects.toThrow(
      "muxa clean cannot ask before it deletes, because its input is not a terminal. To delete with no question, run: muxa clean -y",
    );
    expect(context.lines).toEqual([`log: 2 B  ${logDir}`]);
    expect(fs.readdirSync(logDir)).toEqual(["web.log"]);
  });
});
