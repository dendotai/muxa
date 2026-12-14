import * as path from "node:path";
import { type DirLayout, recordLogDir } from "../dir-layout";
import type { MuxadConfig } from "../muxad";
import type { LogLimits } from "../settings";
import { debugLog, formatError, type Output } from "../utils";
import { startRun, taskLogFile } from "./files";

export interface StartLogFiles {
  /** The log file dekit writes the output of a task to */
  logFileOf(taskPath: string): string;
  /** What muxad keeps under `limits` */
  muxadConfig: MuxadConfig;
}

type Started = { typed: string; taskPath: string }[];

/** The log files a start opens for the processes in `started`, with nothing written: test mode's */
export function unwrittenStartLogFiles(
  layout: DirLayout,
  started: Started,
  limits: LogLimits,
): StartLogFiles {
  const { logDir } = layout;
  const logFileOf = (taskPath: string) => path.join(logDir, taskLogFile(taskPath));
  const logFiles = started.map(({ taskPath }) => logFileOf(taskPath));
  return { logFileOf, muxadConfig: { logDir, logFiles, limits } };
}

/**
 * Open the log files of a start: the start line of each process in `started`, `processes.json`,
 * and the Log directory in the log directory list. Gives no log files, after a warning, when the
 * Log directory cannot take them.
 */
export function openStartLogFiles(
  layout: DirLayout,
  started: Started,
  limits: LogLimits,
  output: Output,
): StartLogFiles | undefined {
  const { logFileOf, muxadConfig } = unwrittenStartLogFiles(layout, started, limits);
  let logFiles: string[];
  try {
    logFiles = startRun(layout, started);
  } catch (error) {
    output.error(
      `Warning: muxa cannot write log files in ${layout.shortLogDir}: ${formatError(error)}`,
    );
    return undefined;
  }
  try {
    recordLogDir(layout);
  } catch (error) {
    // Only `muxa clean` misses the directory
    debugLog(
      `muxa cannot add ${layout.shortLogDir} to the log directory list: ${formatError(error)}`,
    );
  }
  return { logFileOf, muxadConfig: { ...muxadConfig, logFiles } };
}
