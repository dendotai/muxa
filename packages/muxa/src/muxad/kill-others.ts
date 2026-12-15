import type { Runner, RunnerProcess } from "../runner";
import { readKillOthers, writeEndedProcess, writeWatchError } from "./files";

/** What muxad does with the runner it runs in */
export type MuxadRunner = Pick<Runner, "watch" | "stop">;

/** ADR 0011's cap: muxad checks for an ended process at most once per second */
const CHECK_GAP_MS = 1000;

/** dekit's own limit for the runner's answer to a quit */
const STOP_AGAIN_MS = 2000;

/**
 * The first process that ended by itself and is not in `ignored`. dekit shows a stop that it was
 * asked for as `idle`, so `muxa stop` never counts.
 */
function findEndedTask(
  processes: RunnerProcess[],
  ignored: Set<string>,
): RunnerProcess | undefined {
  return processes.find((process) => process.exit && !ignored.has(process.taskPath));
}

/** A task in `ignored` that runs again counts from its next exit */
function forgetRunningTasks(processes: RunnerProcess[], ignored: Set<string>): void {
  for (const process of processes) {
    if (!process.exit) ignored.delete(process.taskPath);
  }
}

/** In muxad: stop the runner muxad runs in, asking again until the stop ends muxad */
export function stopRunner(runner: MuxadRunner): void {
  // A process group of its own, because the stop ends muxad's group
  runner.stop();
  // `dekit runner stop` drops its one quit after STOP_AGAIN_MS and waits 35 s before a kill;
  // a quit that reaches the runner stops muxad's task, so a muxad still running asks again
  setInterval(() => runner.stop(), STOP_AGAIN_MS);
}

/**
 * In muxad: while `-k` is on, stop the runner when a process ends by itself, and leave the process
 * for the screen's muxa to report.
 */
export function watchExits(root: string, runner: MuxadRunner): void {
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
    stopRunner(runner);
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
