import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  exitedTask as exited,
  fakeRunner,
  runningTask as running,
} from "@tests/helpers/fake-runner";
import { breakLogDir, createTempDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MuxadConfig, runMuxad, startMuxad } from "@/muxad";

let cwd: string;
let root: string;
let logDir: string;

beforeEach(() => {
  vi.useFakeTimers();
  cwd = createTempDir("muxa-muxad");
  root = path.join(cwd, ".muxa", "runners", "app");
  logDir = path.join(cwd, ".muxa", "logs");
  fs.mkdirSync(logDir, { recursive: true });
});

afterEach(() => {
  vi.useRealTimers();
  deleteCreatedDirs();
});

describe("with -k", () => {
  it("stops the runner once when a process ends by itself, and reports the process", () => {
    const start = startMuxad(root, { endedBefore: [], runnerRuns: false });
    const runner = fakeRunner();
    runMuxad(root, runner);

    runner.send(running("web"), exited("e2e", 3));
    vi.advanceTimersByTime(0);
    runner.send(exited("web", 1), exited("e2e", 3));
    vi.advanceTimersByTime(1999);

    expect(runner.stops).toBe(1);
    expect(start.reports().ended).toEqual({ name: "e2e", exitCode: 3, signal: null });
  });

  it("stops the runner again each 2 s while muxad still runs, since a quit that reached it stops muxad", () => {
    startMuxad(root, { endedBefore: [], runnerRuns: false });
    const runner = fakeRunner();
    runMuxad(root, runner);

    runner.send(exited("web", 1));
    vi.advanceTimersByTime(0);
    expect(runner.stops).toBe(1);
    vi.advanceTimersByTime(2000);
    expect(runner.stops).toBe(2);
    vi.advanceTimersByTime(2000);
    expect(runner.stops).toBe(3);
  });

  it("counts a process that ended before this start only after it runs again", () => {
    startMuxad(root, { endedBefore: ["api"], runnerRuns: true });
    const runner = fakeRunner();
    runMuxad(root, runner);

    runner.send(exited("api", 0));
    vi.advanceTimersByTime(2000);
    expect(runner.stops).toBe(0);

    runner.send(running("api"));
    runner.send(exited("api", 0));
    vi.advanceTimersByTime(1000);
    expect(runner.stops).toBe(1);
  });

  it("checks for an ended process at most once per second", () => {
    startMuxad(root, { endedBefore: [], runnerRuns: false });
    const runner = fakeRunner();
    runMuxad(root, runner);

    runner.send(running("web"));
    vi.advanceTimersByTime(100);
    runner.send(exited("web", 1));
    vi.advanceTimersByTime(899);
    expect(runner.stops).toBe(0);
    vi.advanceTimersByTime(1);
    expect(runner.stops).toBe(1);
  });

  it("stops nothing while the file that says -k is on is broken", () => {
    startMuxad(root, { endedBefore: [], runnerRuns: false });
    fs.writeFileSync(path.join(root, "kill-others.json"), '{ "endedBefore"');
    const runner = fakeRunner();
    runMuxad(root, runner);

    runner.send(exited("web", 1));
    vi.advanceTimersByTime(2000);
    expect(runner.stops).toBe(0);
  });

  it("reports why muxad cannot watch the processes", () => {
    const start = startMuxad(root, { endedBefore: [], runnerRuns: false });
    const runner = fakeRunner();
    runMuxad(root, runner);

    runner.refuse("bye");

    expect(start.reports().watchError).toBe("bye");
  });
});

it("with -k, stops nothing when a stop made a process idle", () => {
  startMuxad(root, { endedBefore: [], runnerRuns: false });
  const runner = fakeRunner();
  runMuxad(root, runner);

  runner.send({ ...running("web"), live: false }, running("api"));
  vi.advanceTimersByTime(2000);

  expect(runner.stops).toBe(0);
});

describe("without -k", () => {
  it("stops nothing when a process ends, and reports no watch error", () => {
    const start = startMuxad(root, { runnerRuns: false });
    const runner = fakeRunner();
    runMuxad(root, runner);

    runner.send(exited("web", 1));
    runner.refuse("bye");
    vi.advanceTimersByTime(2000);

    expect(runner.stops).toBe(0);
    expect(start.reports()).toEqual({ ended: undefined, watchError: undefined });
  });
});

it("reports nothing to a start of what muxad reported for an earlier start", () => {
  startMuxad(root, { endedBefore: [], config: config([]), runnerRuns: false });
  const runner = fakeRunner();
  runMuxad(root, runner);
  runner.send(exited("web", 1));
  runner.refuse("bye");
  vi.advanceTimersByTime(0);
  breakLogDir(logDir);
  vi.advanceTimersByTime(1000);
  fs.rmSync(logDir);
  fs.mkdirSync(logDir);

  const next = startMuxad(root, { endedBefore: [], config: config([]), runnerRuns: true });

  expect(next.reports()).toEqual({
    ended: undefined,
    watchError: undefined,
    logLimitsError: undefined,
  });
});

describe("the log size limits", () => {
  it("keeps muxad's last failed check until a check passes", () => {
    const start = startMuxad(root, { config: config([]), runnerRuns: false });
    runMuxad(root, fakeRunner());

    breakLogDir(logDir);
    vi.advanceTimersByTime(1000);
    expect(start.reports().logLimitsError).toEqual(expect.any(String));

    fs.rmSync(logDir);
    fs.mkdirSync(logDir);
    vi.advanceTimersByTime(1000);
    expect(start.reports().logLimitsError).toBeUndefined();
  });

  it("reports the start's own first check when muxad reported none", () => {
    breakLogDir(logDir);

    const start = startMuxad(root, { config: config([]), runnerRuns: false });

    expect(start.reports().logLimitsError).toEqual(expect.any(String));
  });

  it("reports no limits error to a start with no log files", () => {
    startMuxad(root, { config: config([]), runnerRuns: false });
    runMuxad(root, fakeRunner());
    breakLogDir(logDir);

    const start = startMuxad(root, { runnerRuns: true });
    // muxad of the earlier start still checks that start's log files
    vi.advanceTimersByTime(1000);

    expect(start.reports().logLimitsError).toBeUndefined();
  });

  it("keeps the log files of the earlier starts in muxad's checks while the runner runs", () => {
    const web = logFile("web");
    startMuxad(root, { config: config([web]), runnerRuns: false });
    startMuxad(root, { config: config([logFile("api")]), runnerRuns: true });
    runMuxad(root, fakeRunner());

    fs.writeFileSync(web, "x".repeat(ROTATION_SIZE));
    vi.advanceTimersByTime(1000);

    expect(fs.statSync(web).size).toBe(0);
    expect(fs.statSync(`${web}.1`).size).toBe(ROTATION_SIZE);
  });

  it.each(["{ broken", "{}"])(
    "limits the log files of a start beside a muxad.json of an earlier one that holds %s",
    (earlier) => {
      fs.mkdirSync(root, { recursive: true });
      fs.writeFileSync(path.join(root, "muxad.json"), earlier);
      const web = logFile("web");
      startMuxad(root, { config: config([web]), runnerRuns: true });
      runMuxad(root, fakeRunner());

      fs.writeFileSync(web, "x".repeat(ROTATION_SIZE));
      vi.advanceTimersByTime(1000);

      expect(fs.statSync(`${web}.1`).size).toBe(ROTATION_SIZE);
    },
  );

  it("drops the log files of the earlier starts when the runner does not run", () => {
    const web = logFile("web");
    startMuxad(root, { config: config([web]), runnerRuns: false });
    startMuxad(root, { config: config([logFile("api")]), runnerRuns: false });
    runMuxad(root, fakeRunner());

    fs.writeFileSync(web, "x".repeat(ROTATION_SIZE));
    vi.advanceTimersByTime(1000);

    expect(fs.statSync(web).size).toBe(ROTATION_SIZE);
  });
});

describe("the screen check", () => {
  it("stops the runner within 1 s once the screen's muxa is gone, and asks again each 2 s", () => {
    startMuxad(root, { runnerRuns: false, screenPid: endedPid() });
    const runner = fakeRunner();
    runMuxad(root, runner);

    vi.advanceTimersByTime(1000);
    expect(runner.stops).toBe(1);
    vi.advanceTimersByTime(2000);
    expect(runner.stops).toBe(2);
  });

  it("stops nothing while another screen's muxa runs", () => {
    startMuxad(root, { runnerRuns: false, screenPid: process.pid });
    startMuxad(root, { runnerRuns: true, screenPid: endedPid() });
    const runner = fakeRunner();
    runMuxad(root, runner);

    vi.advanceTimersByTime(3000);
    expect(runner.stops).toBe(0);
  });

  it("stops nothing after the screen closed, as Detach closes it", () => {
    const pid = endedPid();
    startMuxad(root, { runnerRuns: false, screenPid: pid }).closeScreen();
    const runner = fakeRunner();
    runMuxad(root, runner);

    vi.advanceTimersByTime(3000);
    expect(runner.stops).toBe(0);
  });

  it("stops nothing in a runner that no screen opened", () => {
    startMuxad(root, { runnerRuns: false }).closeScreen();
    const runner = fakeRunner();
    runMuxad(root, runner);

    vi.advanceTimersByTime(3000);
    expect(runner.stops).toBe(0);
  });
});

const endedPid = () => spawnSync("true").pid as number;

/** Half of `maxSizePerProcess`, where muxad rotates a log file */
const ROTATION_SIZE = 1000;

const config = (logFiles: string[]): MuxadConfig => ({
  logDir,
  logFiles,
  limits: { maxSizePerProcess: 2 * ROTATION_SIZE, maxSizeTotal: 100 * ROTATION_SIZE },
});

const logFile = (taskPath: string) => {
  const file = path.join(logDir, `${taskPath}.log`);
  fs.writeFileSync(file, "");
  return file;
};
