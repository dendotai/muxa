import * as fs from "node:fs";
import * as path from "node:path";
import { absoluteLogDir, logDirsInTotal } from "./folder-layout";
import { LogLimiter } from "./log-limits";
import type { LogLimits } from "./settings";
import { formatError } from "./utils";

/**
 * In the runner root while the latest start had `-k`. It lists the tasks that had already ended at
 * that start, so a process that ended before `-k` came on does not stop the others.
 */
const KILL_OTHERS_FILE = "kill-others.json";
/** In the runner root, from muxad: the process whose exit stopped the runner */
const ENDED_FILE = "kill-others-ended.json";
/** In the runner root, from muxad: why it cannot watch the runner's tasks */
const WATCH_ERROR_FILE = "kill-others-error.txt";
/** In the runner root; each start writes it, so a second start's processes join the checks */
const CONFIG_FILE = "muxad.json";
/** In the runner root, while the last check failed; the screen's muxa warns with it after the runner stops */
const LOG_LIMITS_ERROR_FILE = "log-limits-error.txt";

interface KillOthersFile {
  endedBefore: string[];
}

/** What muxad limits: `logDir` as `FolderLayout.shortLogDir` gives it, and the full paths of the log files */
export interface MuxadConfig {
  cwd: string;
  logDir: string;
  logFiles: string[];
  limits: LogLimits;
}

/** A process that ended by itself, as the screen's muxa reports it */
export interface EndedProcess {
  name: string;
  exitCode: number | null;
  signal: number | null;
}

/** What one start tells muxad */
export interface MuxadStart {
  /** With `-k`: the tasks that had ended before this start */
  endedBefore?: string[];
  /** With log files: what muxad limits */
  config?: MuxadConfig;
  runnerRuns: boolean;
}

/** What muxad reported during one start's run */
export interface MuxadReports {
  ended?: EndedProcess;
  watchError?: string;
  logLimitsError?: string;
}

/**
 * Before dekit starts the tasks of a start: tell muxad about the start, and remove what muxad
 * reported for an earlier one, so the screen's muxa reports only what happens in its own run.
 * Returns the error of the first log-limits check.
 */
export function prepareStart(root: string, start: MuxadStart): string | undefined {
  if (start.endedBefore)
    writeAtomically(root, KILL_OTHERS_FILE, { endedBefore: start.endedBefore });
  else fs.rmSync(path.join(root, KILL_OTHERS_FILE), { force: true });
  for (const file of [ENDED_FILE, WATCH_ERROR_FILE, LOG_LIMITS_ERROR_FILE]) {
    fs.rmSync(path.join(root, file), { force: true });
  }
  if (!start.config) return undefined;

  writeMuxadConfig(root, start.config, start.runnerRuns);
  try {
    // Before dekit writes, when a rotation loses no line; muxad checks from then on
    logLimitsCheck(start.config)();
  } catch (error) {
    return formatError(error);
  }
  return undefined;
}

/**
 * After the screen closes: read what muxad reported. After the stop, so muxad writes no later
 * check; dekit's screen would hide a warning during the run.
 */
export function collectReports(
  root: string,
  start: { killOthers: boolean; logFiles: boolean; firstCheckError?: string },
): MuxadReports {
  const reports: MuxadReports = {};
  const ended = readFile(root, ENDED_FILE);
  if (ended !== undefined) {
    try {
      reports.ended = JSON.parse(ended) as EndedProcess;
    } catch {
      // A broken file reports no process
    }
  }
  if (start.killOthers) reports.watchError = readFile(root, WATCH_ERROR_FILE);
  // A muxad of an earlier start may still check that start's log files
  if (start.logFiles) {
    reports.logLimitsError = readFile(root, LOG_LIMITS_ERROR_FILE) ?? start.firstCheckError;
  }
  return reports;
}

/** In muxad: the file of the latest start with `-k`, or nothing while `-k` is off or the file is broken */
export function readKillOthers(
  root: string,
): { content: string; endedBefore: string[] } | undefined {
  const content = readFile(root, KILL_OTHERS_FILE);
  if (content === undefined) return undefined;
  try {
    const { endedBefore } = JSON.parse(content) as KillOthersFile;
    return { content, endedBefore };
  } catch {
    return undefined;
  }
}

export function writeEndedProcess(root: string, ended: EndedProcess): void {
  fs.writeFileSync(path.join(root, ENDED_FILE), JSON.stringify(ended));
}

export function writeWatchError(root: string, message: string): void {
  writeReport(root, WATCH_ERROR_FILE, message);
}

/**
 * In muxad: a check of the log sizes against the latest `muxad.json`, which keeps the last failure
 * in `log-limits-error.txt` for the screen's muxa
 */
export function logLimitsChecker(root: string): () => void {
  let current: { content: string; check: () => void } | undefined;
  return () => {
    const content = readFile(root, CONFIG_FILE);
    if (content === undefined) return;
    try {
      if (content !== current?.content) {
        current = { content, check: logLimitsCheck(JSON.parse(content) as MuxadConfig) };
      }
      current.check();
      fs.rmSync(path.join(root, LOG_LIMITS_ERROR_FILE), { force: true });
    } catch (error) {
      writeReport(root, LOG_LIMITS_ERROR_FILE, formatError(error));
    }
  };
}

function logLimitsCheck({ cwd, logDir, logFiles, limits }: MuxadConfig): () => void {
  const dir = absoluteLogDir(cwd, logDir);
  const limiter = new LogLimiter(dir, logFiles, limits);
  return () => limiter.enforce(logDirsInTotal(dir));
}

/**
 * With `runnerRuns`, the log files of the earlier starts stay in the checks: a start passes only the
 * log files of the processes it starts.
 */
function writeMuxadConfig(root: string, config: MuxadConfig, runnerRuns: boolean): void {
  if (runnerRuns) {
    const content = readFile(root, CONFIG_FILE);
    let earlier: string[] = [];
    try {
      if (content !== undefined) earlier = (JSON.parse(content) as MuxadConfig).logFiles ?? [];
    } catch {
      // A broken file has no log files to keep
    }
    config = { ...config, logFiles: [...new Set([...earlier, ...config.logFiles])] };
  }
  writeAtomically(root, CONFIG_FILE, config);
}

function writeAtomically(root: string, name: string, content: KillOthersFile | MuxadConfig): void {
  const file = path.join(root, name);
  // Renamed, because muxad that reads half a file takes it for broken
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(content));
  fs.renameSync(`${file}.tmp`, file);
}

function writeReport(root: string, name: string, message: string): void {
  try {
    fs.writeFileSync(path.join(root, name), message);
  } catch {
    // A deleted root: the next start writes it again
  }
}

function readFile(root: string, name: string): string | undefined {
  try {
    return fs.readFileSync(path.join(root, name), "utf8");
  } catch {
    return undefined;
  }
}
