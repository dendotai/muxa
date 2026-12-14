import type { MuxadRunner } from "@/muxad";
import type { ControlRunner } from "@/processes";
import type { ControlVerb, RunnerProcess, RunnerWatchHandlers } from "@/runner";

/**
 * A runner whose `watch` sends the task changes a test gives, which records the commands it gets,
 * and which counts its stops
 */
export interface FakeRunner extends MuxadRunner, ControlRunner {
  stops: number;
  /** Each command, as `stop web` */
  commands: string[];
  /** Whether the watch was ended */
  closed: boolean;
  /** Every process of the runner, as a watch event gives them */
  send(...processes: RunnerProcess[]): void;
  /** The runner refuses the watch */
  refuse(message: string): void;
}

export function fakeRunner(
  options: { onControl?: (verb: ControlVerb, taskPath: string) => void } = {},
): FakeRunner {
  let handlers: RunnerWatchHandlers | undefined;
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
    stop() {
      runner.stops++;
    },
    send(...processes: RunnerProcess[]) {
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
