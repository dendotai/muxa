import type { MuxadRunner } from "@/muxad";
import type { ControlRunner } from "@/processes";
import type { ControlVerb, RunnerProcess, RunnerWatchHandlers } from "@/runner";

/**
 * A runner whose `watch` sends the task changes a test gives, which records the commands it gets,
 * and which counts its stops. Its `processes` are the last ones sent, and a stop with a wait ends
 * as `stopOutcome` says.
 */
export interface FakeRunner extends MuxadRunner, ControlRunner {
  stops: number;
  /** Each command, as `stop web` */
  commands: string[];
  closed: boolean;
  /** Every process of the runner, as a watch event gives them */
  send(...processes: RunnerProcess[]): void;
  /** The runner refuses the watch */
  refuse(message: string): void;
}

export function fakeRunner(
  options: {
    onControl?: (verb: ControlVerb, taskPath: string) => void;
    stopOutcome?: "down" | "needed" | "late" | Error;
    /** The processes before the first one sent */
    running?: RunnerProcess[];
  } = {},
): FakeRunner {
  let handlers: RunnerWatchHandlers | undefined;
  let last = options.running;
  const runner: FakeRunner = {
    stops: 0,
    commands: [],
    closed: false,
    watch(given: RunnerWatchHandlers) {
      handlers = given;
      return () => {
        runner.closed = true;
      };
    },
    control(verb, taskPath) {
      runner.commands.push(`${verb} ${taskPath}`);
      options.onControl?.(verb, taskPath);
    },
    stopAndWait(taskPath) {
      runner.commands.push(`stop ${taskPath}`);
      const outcome = options.stopOutcome ?? "down";
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
    processes: () => last,
    stop() {
      runner.stops++;
    },
    send(...processes: RunnerProcess[]) {
      last = processes;
      handlers?.onChange(processes);
    },
    refuse(message: string) {
      handlers?.onError(message);
    },
  };
  return runner;
}

export const runningTask = (taskPath: string): RunnerProcess => ({
  taskPath,
  name: taskPath,
  live: true,
  state: "ready",
});

/** A task that exited by itself */
export const exitedTask = (
  taskPath: string,
  code: number | null,
  signal: number | null = null,
): RunnerProcess => ({
  taskPath,
  name: taskPath,
  live: false,
  state: "exited",
  exit: { code, signal },
});
