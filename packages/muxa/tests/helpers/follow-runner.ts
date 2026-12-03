import { spawn } from "node:child_process";
import { once } from "node:events";
import { text as streamText } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { muxaPath, muxaRuntime } from "./constants";

export interface FollowRun {
  /** Everything muxa printed so far */
  output(): string;
  errors(): Promise<string>;
  waitFor(text: string, timeout?: number): Promise<void>;
  running(): boolean;
  /** Stop muxa until `resume`, as a reader that stops does when the pipe is full */
  pause(): void;
  resume(): void;
  /** Read nothing from the pipe until `readAgain`, while muxa runs, as a pager does */
  stopReading(): void;
  readAgain(): void;
  /** Stop muxa as Ctrl-C does */
  interrupt(): Promise<void>;
}

const running = new Set<{ kill(): void }>();
// A test that fails before `interrupt` leaves no `muxa logs -f` behind
process.on("exit", () => {
  for (const proc of running) proc.kill();
});

/** Run `muxa logs` with these arguments and its output in a pipe, until `interrupt` */
export function followLogs(args: string[], cwd: string): FollowRun {
  const proc = spawn(muxaRuntime, [muxaPath, "logs", ...args], {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
  });
  running.add(proc);
  void once(proc, "exit").then(() => running.delete(proc));
  let output = "";
  const decoder = new TextDecoder();
  // A paused socket stops reading from the pipe, so the pipe fills
  proc.stdout.on("data", (chunk: Buffer) => {
    output += decoder.decode(chunk, { stream: true });
  });
  const ended = once(proc.stdout, "end");

  return {
    output: () => output,
    errors: () => streamText(proc.stderr),
    async waitFor(text, timeout = 5000) {
      const deadline = Date.now() + timeout;
      while (!output.includes(text)) {
        if (proc.exitCode !== null || Date.now() > deadline) {
          const exit = proc.exitCode === null ? "" : ` (exit ${proc.exitCode})`;
          proc.kill("SIGKILL");
          throw new Error(
            `No ${JSON.stringify(text)} in the output${exit}:\n${output.slice(-2000)}`,
          );
        }
        await sleep(20);
      }
    },
    running: () => proc.exitCode === null && proc.signalCode === null,
    pause: () => proc.kill("SIGSTOP"),
    resume: () => proc.kill("SIGCONT"),
    stopReading: () => proc.stdout.pause(),
    readAgain: () => proc.stdout.resume(),
    async interrupt() {
      proc.kill("SIGINT");
      await ended;
    },
  };
}
