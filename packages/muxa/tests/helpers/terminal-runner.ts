import { constants } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { Terminal } from "@xterm/headless";
import * as pty from "node-pty";
import { muxaPath, muxaRuntime } from "./constants";
import { stripAnsi } from "./strip-ansi";

export interface TerminalRun {
  /** Everything muxa drew so far, with escape sequences removed */
  output(): string;
  /** The same with the escape sequences kept */
  rawOutput(): string;
  /** Type keys as a user would; a line ends with "\r", as the Enter key sends it */
  type(keys: string): void;
  /** Wait until the pattern matches the output or the screen as a user sees it */
  waitFor(pattern: RegExp, timeout?: number): Promise<void>;
  exited(timeout?: number): Promise<number>;
  /** The signal that ended muxa, or null when muxa exited by itself */
  signal(): NodeJS.Signals | null;
  /** Send muxa a signal, as a closed terminal sends SIGHUP */
  kill(signal: NodeJS.Signals): void;
}

/**
 * Run muxa in a pseudo-terminal, so it and dekit see a real TTY, as in a user's terminal.
 * MUXA_TEST_MODE stays unset unless `env` sets it, so muxa starts the real dekit.
 */
export function runInTerminal(
  args: string[],
  { cwd, env = {} }: { cwd: string; env?: Record<string, string> },
): TerminalRun {
  const parentEnv = { ...process.env };
  delete parentEnv.MUXA_TEST_MODE;
  delete parentEnv.MUXA_RUNNING;
  let raw = "";

  const proc = pty.spawn(muxaRuntime, [muxaPath, ...args], {
    cwd,
    // A test of the CLAUDE.md question sets the variable to "", so the question shows
    env: { ...parentEnv, MUXA_TEST_SKIP_LOGS_LINE_QUESTION: "1", ...env },
    // node-pty sets TERM to this name; keep the TERM the tests run with
    name: parentEnv.TERM ?? "xterm-256color",
    cols: 120,
    rows: 30,
  });
  // dekit redraws only the cells that changed, so a word on screen can be split by cursor moves in
  // the raw output; the emulated screen holds it whole
  const screen = new Terminal({ cols: 120, rows: 30, allowProposedApi: true });
  proc.onData((data) => {
    raw += data;
    screen.write(data);
  });
  const screenText = () => {
    const buffer = screen.buffer.active;
    const lines: string[] = [];
    for (let row = 0; row < buffer.length; row++) {
      lines.push(buffer.getLine(row)?.translateToString(true) ?? "");
    }
    return lines.join("\n");
  };
  let exitCode: number | null = null;
  let exitSignal: number | undefined;
  const exited = new Promise<number>((resolve) => {
    proc.onExit((exit) => {
      exitSignal = exit.signal;
      exitCode = exit.exitCode;
      resolve(exit.exitCode);
    });
  });

  const output = () => stripAnsi(raw);

  return {
    output,
    rawOutput: () => raw,
    signal: () =>
      (Object.entries(constants.signals).find(([, number]) => number === exitSignal)?.[0] as
        | NodeJS.Signals
        | undefined) ?? null,
    type(keys) {
      proc.write(keys);
    },
    async waitFor(pattern, timeout = 5000) {
      const deadline = Date.now() + timeout;
      while (!pattern.test(output()) && !pattern.test(screenText())) {
        if (exitCode !== null) {
          throw new Error(`muxa exited ${exitCode} before ${pattern}. Output:\n${output()}`);
        }
        if (Date.now() > deadline) {
          proc.kill("SIGKILL");
          throw new Error(
            `Timed out waiting for ${pattern}. Output:\n${output().slice(-2000)}\nRaw:\n${JSON.stringify(raw.slice(-2000))}`,
          );
        }
        await sleep(25);
      }
    },
    kill(signal) {
      proc.kill(signal);
    },
    async exited(timeout = 5000) {
      const timer = setTimeout(() => proc.kill("SIGKILL"), timeout);
      const code = await exited;
      clearTimeout(timer);
      if (exitSignal === constants.signals.SIGKILL) {
        throw new Error(`muxa did not exit in ${timeout}ms. Output:\n${output().slice(-2000)}`);
      }
      return code;
    },
  };
}

/** Quit muxa as a user does, and return its exit code */
export async function quit(run: TerminalRun): Promise<number> {
  run.type("q");
  await run.waitFor(/Save and quit/);
  run.type("x");
  return run.exited();
}
