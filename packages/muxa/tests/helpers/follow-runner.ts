import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { exitOnSignal, muxaPath, muxaRuntime } from "./constants";

export interface FollowRun {
  /** Everything muxa printed so far */
  output(): string;
  errors(): Promise<string>;
  waitFor(text: string, timeout?: number): Promise<void>;
  waitForError(text: string, timeout?: number): Promise<void>;
  running(): boolean;
  /** Stop muxa until `resume`, as a reader that stops does when the pipe is full */
  pause(): void;
  resume(): void;
  /** Read nothing from the pipe until `readAgain`, while muxa runs, as a pager does */
  stopReading(): void;
  readAgain(): void;
  /** Wait until muxa prints something that the stopped reader holds unread */
  waitForUnread(timeout?: number): Promise<void>;
  /** Stop muxa as Ctrl-C does */
  interrupt(): Promise<void>;
}

const running = new Set<{ kill(): void }>();
// A test that fails before `interrupt` leaves no `muxa logs -f` behind
process.on("exit", () => {
  for (const proc of running) proc.kill();
});

/** Run `muxa logs` with these arguments and its output in a pipe, until `interrupt`; `debug` sets `MUXA_DEBUG`, so a test can wait for a debug line */
export function followLogs(args: string[], cwd: string, { debug = false } = {}): FollowRun {
  const proc = spawn(muxaRuntime, [muxaPath, "logs", ...args], {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...exitOnSignal, ...(debug && { MUXA_DEBUG: "1" }) },
  });
  running.add(proc);
  void once(proc, "exit").then(() => running.delete(proc));
  let output = "";
  const decoder = new TextDecoder();
  // A paused socket reads one buffer more and then stops reading from the pipe, so the pipe fills
  proc.stdout.on("data", (chunk: Buffer) => {
    output += decoder.decode(chunk, { stream: true });
  });
  const ended = once(proc.stdout, "end");
  let errorOutput = "";
  proc.stderr.setEncoding("utf8");
  proc.stderr.on("data", (chunk: string) => {
    errorOutput += chunk;
  });
  const stderrEnded = once(proc.stderr, "end");

  const waitIn = async (read: () => string, text: string, timeout: number) => {
    const deadline = Date.now() + timeout;
    while (!read().includes(text)) {
      if (proc.exitCode !== null || Date.now() > deadline) {
        const exit = proc.exitCode === null ? "" : ` (exit ${proc.exitCode})`;
        proc.kill("SIGKILL");
        throw new Error(`No ${JSON.stringify(text)} in the output${exit}:\n${read().slice(-2000)}`);
      }
      await sleep(20);
    }
  };

  return {
    output: () => output,
    errors: async () => {
      await stderrEnded;
      return errorOutput;
    },
    waitFor: (text, timeout = 5000) => waitIn(() => output, text, timeout),
    waitForError: (text, timeout = 5000) => waitIn(() => errorOutput, text, timeout),
    running: () => proc.exitCode === null && proc.signalCode === null,
    pause: () => proc.kill("SIGSTOP"),
    resume: () => proc.kill("SIGCONT"),
    stopReading: () => proc.stdout.pause(),
    readAgain: () => proc.stdout.resume(),
    async waitForUnread(timeout = 5000) {
      const deadline = Date.now() + timeout;
      while (proc.stdout.readableLength === 0) {
        if (proc.exitCode !== null || Date.now() > deadline) {
          proc.kill("SIGKILL");
          throw new Error("muxa printed nothing for the stopped reader");
        }
        await sleep(20);
      }
    },
    async interrupt() {
      proc.kill("SIGINT");
      await ended;
    },
  };
}
