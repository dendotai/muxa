import type { MuxadRunner } from "@/muxad";
import type { RunnerProcess, RunnerWatchHandlers } from "@/runner";

/** A runner for muxad whose `watch` sends the task changes a test gives, and which counts its stops */
export interface FakeRunner extends MuxadRunner {
  stops: number;
  /** Every process of the runner, as a watch event gives them */
  send(...processes: RunnerProcess[]): void;
  /** The runner refuses the watch */
  refuse(message: string): void;
}

export function fakeRunner(): FakeRunner {
  let handlers: RunnerWatchHandlers | undefined;
  const runner: FakeRunner = {
    stops: 0,
    watch(given: RunnerWatchHandlers) {
      handlers = given;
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
});

/** A task that exited by itself */
export const exitedTask = (
  taskPath: string,
  code: number | null,
  signal: number | null = null,
): RunnerProcess => ({ taskPath, name: taskPath, live: false, exit: { code, signal } });
