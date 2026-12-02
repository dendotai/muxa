import * as os from "node:os";
import { processesOf } from "./kill-others";
import { printOutputs } from "./logs";
import { type RunnerTask, runnerRuns } from "./runner";
import { watchRunnerTasks } from "./runner-events";
import { formatError } from "./utils";

/** A process that ended by itself, or one that `muxa stop` stopped */
const ENDED_STATES = ["exited", "done", "idle"];

export interface NoTerminalRun {
  dekit: string;
  root: string;
  /** The log file and the tab name of each process this start started */
  outputs: { file: string; tabName: string }[];
  /** The task paths that had ended before this start, which give no exit code */
  endedBefore: string[];
  killOthers: boolean;
  stop: () => void;
}

/**
 * With no terminal, in place of dekit's screen: print the processes' output until they end, then
 * stop the runner. The result is the exit code of the first process that failed, or 0. With `-k`,
 * muxad stops the runner, and the result is undefined.
 */
export async function runWithNoTerminal({
  dekit,
  root,
  outputs,
  endedBefore,
  killOthers,
  stop,
}: NoTerminalRun): Promise<number | undefined> {
  const ignored = new Set(endedBefore);
  let firstFailure: number | undefined;
  /** From a signal, or a failure of muxa itself, ahead of the processes' code */
  let ownCode: number | undefined;
  let isEnding = false;
  let finish = () => {};
  const ended = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const end = () => {
    if (isEnding) return;
    isEnding = true;
    // Before the last read of the log files, so the runner writes the last lines first
    try {
      stop();
    } catch (error) {
      console.error(`Warning: ${formatError(error)}`);
    }
    finish();
  };

  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      ownCode = 128 + os.constants.signals[signal];
      end();
    });
  }

  watchRunnerTasks(dekit, root, {
    onChange(tasks) {
      const processes = processesOf(tasks);
      for (const task of processes) {
        if (!ENDED_STATES.includes(task.state)) ignored.delete(task.path);
        else if (task.state === "exited" && !ignored.has(task.path)) {
          ignored.add(task.path);
          firstFailure ??= failureCode(task);
        }
      }
      // With -k, muxad stops the runner and writes the process that ended
      if (!killOthers && processes.every((task) => ENDED_STATES.includes(task.state))) end();
    },
    onError(message) {
      // With no watch, muxa cannot tell when the processes end
      console.error(`Error: muxa cannot watch the processes, so it stops them: ${message}`);
      ownCode ??= 1;
      end();
    },
    onClose() {
      if (!runnerRuns(dekit, root)) finish();
    },
  });

  const several = outputs.length > 1;
  // `ended` too, because with no log files there is nothing to print and the processes still run
  await Promise.all([
    ended,
    printOutputs(
      outputs.map(({ file, tabName }) => ({ file, prefix: several ? `[${tabName}] ` : "" })),
      ended,
      end,
    ),
  ]);
  return ownCode ?? (killOthers ? undefined : (firstFailure ?? 0));
}

/** The exit code of a run that failed, as a shell gives it, or undefined for exit code 0 */
function failureCode(task: RunnerTask): number | undefined {
  if (task.signal) return 128 + task.signal;
  return task.exit_code ? task.exit_code : undefined;
}
