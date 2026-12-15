import * as path from "node:path";
import { type DirLayout, recordLogDir } from "../dir-layout";
import type { MuxadConfig } from "../muxad";
import type { LogLimits } from "../settings";
import { debugLog, formatError, type Output } from "../utils";
import { type StartedProcess, startRun, taskLogFile } from "./files";

export interface StartLogFiles {
  /** The log file dekit writes the output of a task to */
  logFileOf(taskPath: string): string;
  /** What muxad keeps under `limits` */
  muxadConfig: MuxadConfig;
}

/** The log files a start opens for the processes in `started`, with nothing written: test mode's */
export function unwrittenStartLogFiles(
  layout: DirLayout,
  started: StartedProcess[],
  limits: LogLimits,
): StartLogFiles {
  const { logDir } = layout;
  const logFileOf = (taskPath: string) => path.join(logDir, taskLogFile(taskPath));
  const logFiles = started.map(({ taskPath }) => logFileOf(taskPath));
  return { logFileOf, muxadConfig: { logDir, logFiles, limits } };
}

/**
 * Open the log files of a start: the start line of each process in `started`, `processes.json`,
 * and the Log directory in the log directory list. `beside` are the task paths of the processes
 * that start with them and have their log files open already. Gives no log files, after a warning, when the
 * Log directory cannot take them.
 */
export function openStartLogFiles(
  layout: DirLayout,
  started: StartedProcess[],
  limits: LogLimits,
  output: Output,
  beside: string[] = [],
): StartLogFiles | undefined {
  const { logFileOf, muxadConfig } = unwrittenStartLogFiles(layout, started, limits);
  let logFiles: string[];
  try {
    logFiles = startRun(layout, started, beside);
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
