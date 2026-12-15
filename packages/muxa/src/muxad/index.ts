import * as fs from "node:fs";
import {
  collectReports,
  logLimitsChecker,
  type MuxadConfig,
  type MuxadReports,
  type MuxadStart,
  prepareStart,
  readKillOthers,
  writeMuxadConfig,
} from "./files";
import { type MuxadRunner, watchExits } from "./kill-others";
import { removeScreen, screenChecker, writeScreen } from "./screens";

export type { EndedProcess, MuxadConfig, MuxadReports, MuxadStart } from "./files";
export type { MuxadRunner } from "./kill-others";

const CHECK_INTERVAL_MS = 1000;

/** One screen's side of the files it shares with muxad */
export interface MuxadHandle {
  /**
   * After the screen closes: what muxad reported during this start's run. After the stop, so
   * muxad writes no later check; dekit's screen would hide a warning during the run.
   */
  reports(): MuxadReports;
  /** After the screen closes by any choice, Detach included, so muxad does not stop the runner */
  closeScreen(): void;
}

/** The handle of a start, whose saved processes are known only once the runner runs */
export interface MuxadStartHandle extends MuxadHandle {
  /** Limit the log files of `config` too, beside the ones of the start */
  addLogFiles(config: MuxadConfig): void;
}

/**
 * Before dekit starts the tasks of a start, in the runner root: tell muxad about the start and its screen, remove
 * what muxad reported for an earlier one, and check the log sizes once, when a rotation loses no line
 */
export function startMuxad(root: string, start: MuxadStart): MuxadStartHandle {
  fs.mkdirSync(root, { recursive: true });
  const firstCheckError = prepareStart(root, start);
  const { screenPid } = start;
  if (screenPid !== undefined) writeScreen(root, screenPid);
  return {
    addLogFiles: (config) => writeMuxadConfig(root, config, true),
    closeScreen: () => {
      if (screenPid !== undefined) removeScreen(root, screenPid);
    },
    reports: () =>
      collectReports(root, {
        killOthers: start.endedBefore !== undefined,
        hasLogFiles: start.config !== undefined,
        firstCheckError,
      }),
  };
}

/**
 * For a screen that opens on the processes of an earlier start: add its record beside the other
 * screens', and leave what that start told muxad as it is
 */
export function joinMuxad(root: string, screenPid: number): MuxadHandle {
  writeScreen(root, screenPid);
  return {
    closeScreen: () => removeScreen(root, screenPid),
    reports: () =>
      collectReports(root, {
        killOthers: readKillOthers(root) !== undefined,
        hasLogFiles: true,
      }),
  };
}

/**
 * Check the log sizes and the screens once per second, and watch for an exit under `-k`, until dekit
 * stops the task
 */
export function runMuxad(root: string, runner: MuxadRunner): void {
  const checkLogLimits = logLimitsChecker(root);
  const checkScreens = screenChecker(root, runner);
  const check = () => {
    checkLogLimits();
    checkScreens();
  };
  check();
  setInterval(check, CHECK_INTERVAL_MS);
  watchExits(root, runner);
}
