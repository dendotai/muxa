import * as fs from "node:fs";
import * as path from "node:path";
import { createTempDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  collectReports,
  logLimitsChecker,
  type MuxadConfig,
  prepareStart,
  readKillOthers,
  writeEndedProcess,
  writeWatchError,
} from "@/muxad-files";

const MB = 1024 * 1024;

describe("muxad files", () => {
  let root: string;
  let cwd: string;

  const config = (logFiles: string[]): MuxadConfig => ({
    logDir: path.join(cwd, ".muxa/logs"),
    logFiles,
    limits: { maxSizePerProcess: 10 * MB, maxSizeTotal: 100 * MB },
  });
  const file = (name: string) => path.join(root, name);

  beforeEach(() => {
    cwd = createTempDir("muxa-muxad-files");
    root = path.join(cwd, ".muxa", "app");
    fs.mkdirSync(path.join(cwd, ".muxa", "logs"), { recursive: true });
    fs.mkdirSync(root, { recursive: true });
  });

  afterEach(deleteCreatedDirs);

  it("writes kill-others.json with the tasks that ended before a start with -k", () => {
    prepareStart(root, { endedBefore: ["api"], runnerRuns: true });

    expect(JSON.parse(fs.readFileSync(file("kill-others.json"), "utf8"))).toEqual({
      endedBefore: ["api"],
    });
    expect(readKillOthers(root)?.endedBefore).toEqual(["api"]);
  });

  it("removes kill-others.json at a start without -k", () => {
    fs.writeFileSync(file("kill-others.json"), JSON.stringify({ endedBefore: [] }));

    prepareStart(root, { runnerRuns: true });

    expect(fs.existsSync(file("kill-others.json"))).toBe(false);
    expect(readKillOthers(root)).toBeUndefined();
  });

  it("removes what muxad reported for an earlier start", () => {
    writeEndedProcess(root, { name: "web", exitCode: 1, signal: null });
    writeWatchError(root, "bye");
    fs.writeFileSync(file("log-limits-error.txt"), "full disk");

    prepareStart(root, { endedBefore: [], config: config([]), runnerRuns: false });

    expect(collectReports(root, { killOthers: true, hasLogFiles: true })).toEqual({
      ended: undefined,
      watchError: undefined,
      logLimitsError: undefined,
    });
  });

  it("writes muxad.json with the fields muxad reads", () => {
    prepareStart(root, { config: config(["/logs/web.log"]), runnerRuns: false });

    expect(JSON.parse(fs.readFileSync(file("muxad.json"), "utf8"))).toEqual(
      config(["/logs/web.log"]),
    );
  });

  it("keeps the log files of the earlier starts while the runner runs", () => {
    prepareStart(root, { config: config(["/logs/web.log"]), runnerRuns: false });
    prepareStart(root, { config: config(["/logs/api.log", "/logs/web.log"]), runnerRuns: true });

    expect(JSON.parse(fs.readFileSync(file("muxad.json"), "utf8")).logFiles).toEqual([
      "/logs/web.log",
      "/logs/api.log",
    ]);
  });

  it("drops the earlier log files when the runner does not run", () => {
    prepareStart(root, { config: config(["/logs/web.log"]), runnerRuns: false });
    prepareStart(root, { config: config(["/logs/api.log"]), runnerRuns: false });

    expect(JSON.parse(fs.readFileSync(file("muxad.json"), "utf8")).logFiles).toEqual([
      "/logs/api.log",
    ]);
  });

  it("collects what muxad wrote during the run", () => {
    prepareStart(root, { endedBefore: [], config: config([]), runnerRuns: false });
    writeEndedProcess(root, { name: "e2e", exitCode: 3, signal: null });
    writeWatchError(root, "bye");
    fs.writeFileSync(file("log-limits-error.txt"), "full disk");

    expect(collectReports(root, { killOthers: true, hasLogFiles: true })).toEqual({
      ended: { name: "e2e", exitCode: 3, signal: null },
      watchError: "bye",
      logLimitsError: "full disk",
    });
  });

  it("leaves out the watch error without -k", () => {
    writeWatchError(root, "bye");

    expect(
      collectReports(root, { killOthers: false, hasLogFiles: false }).watchError,
    ).toBeUndefined();
  });

  it("reports no limits error from an earlier run at a start with no log files", () => {
    fs.writeFileSync(file("log-limits-error.txt"), "an earlier run's error");

    prepareStart(root, { runnerRuns: false });

    expect(collectReports(root, { killOthers: false, hasLogFiles: false }).logLimitsError).toBe(
      undefined,
    );
  });

  it("keeps the last failed check of muxad in log-limits-error.txt until a check passes", () => {
    prepareStart(root, { config: config([]), runnerRuns: false });
    const check = logLimitsChecker(root);
    const logDir = path.join(cwd, ".muxa", "logs");

    // A file where the Log directory should be fails the check
    fs.rmSync(logDir, { recursive: true });
    fs.writeFileSync(logDir, "");
    check();
    expect(fs.existsSync(file("log-limits-error.txt"))).toBe(true);

    fs.rmSync(logDir);
    fs.mkdirSync(logDir);
    check();
    expect(fs.existsSync(file("log-limits-error.txt"))).toBe(false);
  });

  it("returns the first check's error, which collect reports when muxad wrote none", () => {
    // A file where the Log directory should be fails the check
    fs.rmSync(path.join(cwd, ".muxa", "logs"), { recursive: true });
    fs.writeFileSync(path.join(cwd, ".muxa", "logs"), "");

    const firstCheckError = prepareStart(root, { config: config([]), runnerRuns: false });

    expect(firstCheckError).toEqual(expect.any(String));
    expect(collectReports(root, { killOthers: false, hasLogFiles: true, firstCheckError })).toEqual(
      {
        ended: undefined,
        logLimitsError: firstCheckError,
      },
    );
  });
});
