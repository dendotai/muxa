import * as fs from "node:fs";
import type { Runner } from "../runner";
import {
  collectReports,
  logLimitsChecker,
  type MuxadReports,
  type MuxadStart,
  prepareStart,
} from "./files";
import { watchExits } from "./kill-others";

export type { EndedProcess, MuxadConfig, MuxadReports, MuxadStart } from "./files";

const CHECK_INTERVAL_MS = 1000;

/** What muxad does with the runner it runs in */
export type MuxadRunner = Pick<Runner, "watch" | "stop">;

/** One start's side of the files it shares with muxad */
export interface MuxadHandle {
  /**
   * After the screen closes: what muxad reported during this start's run. After the stop, so
   * muxad writes no later check; dekit's screen would hide a warning during the run.
   */
  reports(): MuxadReports;
}

/**
 * Before dekit starts the tasks of a start, in the runner root: tell muxad about the start, remove
 * what muxad reported for an earlier one, and check the log sizes once, when a rotation loses no line
 */
export function startMuxad(root: string, start: MuxadStart): MuxadHandle {
  fs.mkdirSync(root, { recursive: true });
  const firstCheckError = prepareStart(root, start);
  return {
    reports: () =>
      collectReports(root, {
        killOthers: start.endedBefore !== undefined,
        hasLogFiles: start.config !== undefined,
        firstCheckError,
      }),
  };
}

/** Check the log sizes once per second, and watch for an exit under `-k`, until dekit stops the task */
export function runMuxad(root: string, runner: MuxadRunner): void {
  const check = logLimitsChecker(root);
  check();
  setInterval(check, CHECK_INTERVAL_MS);
  watchExits(root, runner);
}
