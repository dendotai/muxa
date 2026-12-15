// The real muxa, the one this repo builds, for the test that compares the simulated screen with it.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import { constants } from "node:os";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Terminal } from "@xterm/headless";
import * as pty from "node-pty";

// The environment of this test run as plain strings, which a child process takes
const parentEnv = (): Record<string, string> =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );

const muxaPackageJson = createRequire(import.meta.url).resolve("@den-ai/muxa/package.json");
const muxaBin = path.join(path.dirname(muxaPackageJson), "dist", "index.js");

/**
 * The dekit binary that muxa starts, found as `dekitBinaryPath` in `packages/muxa/src/dekit.ts`
 * finds it: through `@dekit/cli` and its package for this platform. The package exports only its
 * parser, so the docs tests cannot call that function.
 */
function dekitBinary(): string {
  const cliPackageJson = createRequire(muxaPackageJson).resolve("@dekit/cli/package.json");
  const platformPackageJson = createRequire(cliPackageJson).resolve(
    `@dekit/dekit-${process.platform}-${process.arch}/package.json`,
  );
  return path.join(path.dirname(platformPackageJson), "bin", "dekit");
}

/**
 * Where a muxa started in `cwd` keeps its state: inside `cwd`, so the list of Log directories that
 * `muxa clean` reads on the developer's machine stays as it was, and the runner's root is inside
 * the directory that `cleanupFixture` deletes.
 */
const stateHomeOf = (cwd: string) => path.join(cwd, ".state");

/** A new directory under the system's temporary directory, named after `prefix` */
export function createTempWorkspace(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
}

/** Writes `<rootDir>/<relativePath>/package.json` with `name` and `extras` */
export function createPackageJson(
  rootDir: string,
  relativePath: string,
  name: string,
  extras: Record<string, unknown> = {},
): void {
  const dir = path.join(rootDir, relativePath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name, version: "1.0.0", ...extras }, null, 2),
  );
}

/** Deletes `dir`, after it stops each runner whose root is inside it: a runner outlives a muxa that a failed test killed. */
export function cleanupFixture(dir: string): void {
  const real = fs.realpathSync(dir);
  // dekit lists the runners of the state directory the muxa under test had
  const env = { ...parentEnv(), XDG_STATE_HOME: stateHomeOf(real) };
  const list = spawnSync(dekitBinary(), ["runner", "list"], { encoding: "utf8", env }).stdout ?? "";
  for (const [, root] of list.matchAll(/^\[running\] .*? root=(\S+)/gm)) {
    if (root?.startsWith(`${real}${path.sep}`)) {
      spawnSync(dekitBinary(), ["-C", root, "runner", "stop"], { env });
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

export interface TerminalRun {
  /** Everything muxa drew so far, with the escape sequences kept */
  rawOutput(): string;
  /** Type keys as a user would */
  type(keys: string): void;
  /** Wait until the pattern matches the screen as a user sees it */
  waitFor(pattern: RegExp, timeout?: number): Promise<void>;
  exited(timeout?: number): Promise<number>;
}

/** Runs the real muxa in a pseudo-terminal of 120 by 30 cells, so it and dekit see a real TTY. */
export function runInTerminal(args: string[], { cwd }: { cwd: string }): TerminalRun {
  const env: Record<string, string> = {
    ...parentEnv(),
    MUXA_TEST_SKIP_LOGS_LINE_QUESTION: "1",
    XDG_STATE_HOME: stateHomeOf(fs.realpathSync(cwd)),
  };
  delete env.MUXA_TEST_MODE;
  delete env.MUXA_RUNNING;
  let raw = "";
  const proc = pty.spawn(process.execPath, [muxaBin, ...args], {
    cwd,
    env,
    name: process.env.TERM ?? "xterm-256color",
    cols: 120,
    rows: 30,
  });
  // dekit redraws only the cells that changed, so the emulated screen holds a word the raw output splits
  const screen = new Terminal({ cols: 120, rows: 30, allowProposedApi: true });
  proc.onData((data) => {
    raw += data;
    screen.write(data);
  });
  const screenText = () => {
    const buffer = screen.buffer.active;
    return Array.from(
      { length: buffer.length },
      (_, row) => buffer.getLine(row)?.translateToString(true) ?? "",
    ).join("\n");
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
  return {
    rawOutput: () => raw,
    type: (keys) => proc.write(keys),
    async waitFor(pattern, timeout = 5000) {
      const deadline = Date.now() + timeout;
      while (!pattern.test(screenText())) {
        if (exitCode !== null) throw new Error(`muxa exited ${exitCode} before ${pattern}`);
        if (Date.now() > deadline) {
          proc.kill("SIGKILL");
          throw new Error(`Timed out waiting for ${pattern}. Screen:\n${screenText()}`);
        }
        await sleep(25);
      }
    },
    async exited(timeout = 5000) {
      const timer = setTimeout(() => proc.kill("SIGKILL"), timeout);
      const code = await exited;
      clearTimeout(timer);
      if (exitSignal === constants.signals.SIGKILL)
        throw new Error(`muxa did not exit in ${timeout}ms`);
      return code;
    },
  };
}
