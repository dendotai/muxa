import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { type RunnerTask, stopRunner, taskName } from "./runner";
import { watchRunnerTasks } from "./runner-events";

/** ADR 0011's cap: muxad checks for an ended process at most once per second */
const CHECK_GAP_MS = 1000;
/**
 * In the runner root while the latest start had `-k`. It lists the tasks that had already ended at
 * that start, so a process that ended before `-k` came on does not stop the others.
 */
const KILL_OTHERS_FILE = "kill-others.json";
/** In the runner root, from muxad: the process whose exit stopped the runner */
const ENDED_FILE = "kill-others-ended.json";
/** In the runner root, from muxad: why it cannot watch the runner's tasks */
const WATCH_ERROR_FILE = "kill-others-error.txt";

interface KillOthersFile {
  endedBefore: string[];
}

/** A process that ended by itself, as the screen's muxa reports it */
export interface EndedProcess {
  name: string;
  exitCode: number | null;
  signal: number | null;
}

export function writeKillOthers(root: string, endedBefore: string[]): void {
  const file = path.join(root, KILL_OTHERS_FILE);
  const content: KillOthersFile = { endedBefore };
  // Renamed, because muxad that reads half a file takes it for broken
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(content));
  fs.renameSync(`${file}.tmp`, file);
}

export function removeKillOthers(root: string): void {
  fs.rmSync(path.join(root, KILL_OTHERS_FILE), { force: true });
}

/**
 * The first process that ended by itself and is not in `ignored`. dekit shows a stop that it was
 * asked for as `idle`, so `muxa stop` never counts.
 */
export function findEndedTask(tasks: RunnerTask[], ignored: Set<string>): RunnerTask | undefined {
  return processesOf(tasks).find((task) => task.state === "exited" && !ignored.has(task.path));
}

/** A task in `ignored` that runs again counts from its next exit */
export function forgetRunningTasks(tasks: RunnerTask[], ignored: Set<string>): void {
  for (const task of processesOf(tasks)) {
    if (task.state !== "exited") ignored.delete(task.path);
  }
}

/** Leaves out muxad's own task and any other in a space of its own */
export function processesOf(tasks: RunnerTask[]): RunnerTask[] {
  return tasks.filter((task) => !task.path.startsWith("@"));
}

/**
 * In muxad: while `-k` is on, stop the runner when a process ends by itself, and leave the process
 * for the screen's muxa to report.
 */
export function watchExits(dekit: string, root: string): void {
  let tasks: RunnerTask[] = [];
  let killOthers: { content: string; ignored: Set<string> } | undefined;
  let lastCheck = 0;
  let timer: NodeJS.Timeout | undefined;
  let stopping = false;

  const readKillOthers = () => {
    let content: string;
    try {
      content = fs.readFileSync(path.join(root, KILL_OTHERS_FILE), "utf8");
    } catch {
      killOthers = undefined;
      return;
    }
    if (content === killOthers?.content) return;
    try {
      const { endedBefore } = JSON.parse(content) as KillOthersFile;
      killOthers = { content, ignored: new Set(endedBefore) };
    } catch {
      killOthers = undefined;
    }
  };

  const check = () => {
    timer = undefined;
    lastCheck = Date.now();
    const ended = killOthers && findEndedTask(tasks, killOthers.ignored);
    if (!ended || stopping) return;
    stopping = true;
    writeEndedProcess(root, ended);
    // A process group of its own, because the stop ends muxad's group
    spawn(dekit, stopRunner(root), { detached: true, stdio: "ignore" }).unref();
  };

  watchRunnerTasks(dekit, root, {
    onChange(changed) {
      tasks = changed;
      readKillOthers();
      // On each event, since a run that starts and ends within one gap is gone by the check
      if (killOthers) forgetRunningTasks(tasks, killOthers.ignored);
      if (timer === undefined)
        timer = setTimeout(check, Math.max(0, lastCheck + CHECK_GAP_MS - Date.now()));
    },
    onError(message) {
      try {
        fs.writeFileSync(path.join(root, WATCH_ERROR_FILE), message);
      } catch {
        // A deleted root: the next start writes it again
      }
    },
  });
}

function writeEndedProcess(root: string, task: RunnerTask): void {
  const ended: EndedProcess = {
    name: taskName(task),
    exitCode: task.exit_code ?? null,
    signal: task.signal ?? null,
  };
  fs.writeFileSync(path.join(root, ENDED_FILE), JSON.stringify(ended));
}

export function readEndedProcess(root: string): EndedProcess | undefined {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, ENDED_FILE), "utf8")) as EndedProcess;
  } catch {
    return undefined;
  }
}

export function readWatchError(root: string): string | undefined {
  try {
    return fs.readFileSync(path.join(root, WATCH_ERROR_FILE), "utf8");
  } catch {
    return undefined;
  }
}

/** Before a start, so the screen's muxa reports only what happens in its own run */
export function removeKillOthersReports(root: string): void {
  fs.rmSync(path.join(root, ENDED_FILE), { force: true });
  fs.rmSync(path.join(root, WATCH_ERROR_FILE), { force: true });
}

/** What the screen's muxa prints after muxad stopped the runner, and the code muxa exits with */
export function reportEndedProcess({ name, exitCode, signal }: EndedProcess): {
  message: string;
  code: number;
} {
  if (!signal) {
    return {
      message: `${name} exited with code ${exitCode ?? 0}, so muxa stopped every process.`,
      code: exitCode ?? 0,
    };
  }
  const signalName = Object.entries(os.constants.signals).find(([, n]) => n === signal)?.[0];
  return {
    message: `${name} stopped on ${signalName ?? `signal ${signal}`}, so muxa stopped every process.`,
    // A shell's exit code for a program that a signal stopped
    code: 128 + signal,
  };
}
