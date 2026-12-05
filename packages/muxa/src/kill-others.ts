import * as os from "node:os";
import {
  type EndedProcess,
  readKillOthers,
  writeEndedProcess,
  writeWatchError,
} from "./muxad-files";
import { type RunnerProcess, runnerAt } from "./runner";

/** ADR 0011's cap: muxad checks for an ended process at most once per second */
const CHECK_GAP_MS = 1000;

/**
 * The first process that ended by itself and is not in `ignored`. dekit shows a stop that it was
 * asked for as `idle`, so `muxa stop` never counts.
 */
export function findEndedTask(
  processes: RunnerProcess[],
  ignored: Set<string>,
): RunnerProcess | undefined {
  return processes.find((process) => process.exit && !ignored.has(process.taskPath));
}

/** A task in `ignored` that runs again counts from its next exit */
export function forgetRunningTasks(processes: RunnerProcess[], ignored: Set<string>): void {
  for (const process of processes) {
    if (!process.exit) ignored.delete(process.taskPath);
  }
}

/**
 * In muxad: while `-k` is on, stop the runner when a process ends by itself, and leave the process
 * for the screen's muxa to report.
 */
export function watchExits(root: string): void {
  const runner = runnerAt(root);
  let tasks: RunnerProcess[] = [];
  let killOthers: { content: string; ignored: Set<string> } | undefined;
  let lastCheck = 0;
  let timer: NodeJS.Timeout | undefined;
  let stopping = false;

  const check = () => {
    timer = undefined;
    lastCheck = Date.now();
    const ended = killOthers && findEndedTask(tasks, killOthers.ignored);
    if (!ended || stopping) return;
    stopping = true;
    const { name, exit } = ended;
    writeEndedProcess(root, { name, exitCode: exit?.code ?? null, signal: exit?.signal ?? null });
    // A process group of its own, because the stop ends muxad's group
    runner.stop();
  };

  runner.watch({
    onChange(changed) {
      tasks = changed;
      const file = readKillOthers(root);
      if (file?.content !== killOthers?.content) {
        killOthers = file && { content: file.content, ignored: new Set(file.endedBefore) };
      }
      // On each event, since a run that starts and ends within one gap is gone by the check
      if (killOthers) forgetRunningTasks(tasks, killOthers.ignored);
      if (timer === undefined)
        timer = setTimeout(check, Math.max(0, lastCheck + CHECK_GAP_MS - Date.now()));
    },
    onError(message) {
      writeWatchError(root, message);
    },
  });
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
