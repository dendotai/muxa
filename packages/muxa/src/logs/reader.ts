import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/** Where `muxa logs` prints a process's output: stdout in the CLI, a recorder in a unit test */
export interface LogOutput {
  /** Whether the reader shows colors: a terminal */
  colors: boolean;
  /** Resolves once the reader takes `text`, or once the reader is gone */
  write(text: string): Promise<void>;
  /** The exit code once the reader is gone: 0 when it closed, 1 on any other error */
  exitCode(): number | undefined;
  /**
   * Starts to watch for a reader that closes while muxa has nothing to write, and returns the check
   * to run each time muxa finds no new output
   */
  watchReader(): () => void;
}

export function stdoutLogOutput(out: NodeJS.WriteStream = process.stdout): LogOutput {
  let code: number | undefined;
  // A reader that has enough, such as `head`, closes the pipe
  const recordError = (error: NodeJS.ErrnoException) => {
    code ??= error.code === "EPIPE" ? 0 : 1;
  };
  out.on("error", recordError);
  return {
    colors: out.isTTY === true,
    write: (text) =>
      new Promise((resolve) => {
        if (code !== undefined) return resolve();
        out.write(text, (error) => {
          if (error) recordError(error);
          resolve();
        });
      }),
    exitCode: () => code,
    watchReader: () =>
      readerCheck(() => {
        code ??= 0;
      }),
  };
}

/**
 * Calls `closed` when the reader of a pipe or socket on stdout, such as `grep -m1`, closes it while
 * muxa has nothing to write, because a write is the only other way muxa learns of it (`EPIPE`).
 * Returns the check to run each time muxa finds no new output.
 */
export function readerCheck(
  closed: () => void,
  fd = 1,
  platform: NodeJS.Platform = process.platform,
): () => void {
  const stdout = fs.fstatSync(fd);
  if (stdout.isFIFO() && platform === "linux") {
    watchWithTail(closed, fd);
    return () => {};
  }
  if (!stdout.isFIFO() && !stdout.isSocket()) return () => {};
  return () => {
    try {
      fs.writeSync(fd, "");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EPIPE") closed();
    }
  };
}

/**
 * Linux accepts a write of no bytes to a pipe with no reader, and Node has no `poll`. `tail` with
 * `--pid` looks at its stdout and ends when the reader closes: GNU `tail` on SIGPIPE at once, the
 * uutils `tail` with code 0 at its next look, which `-s` makes 0.1 s.
 * `--pid` ends it when muxa dies. A `tail` with no `--pid`, such as busybox's, fails at once, and
 * muxa ends at its next write.
 * The uutils `tail` looks only after 0.1 s with no write to the file it follows, and a write to
 * `/dev/null` by any program counts. So it follows a file of its own that no program can open: an
 * empty file deleted once open, which it reaches through its fd 3.
 */
function watchWithTail(closed: () => void, fd: number): void {
  const file = path.join(os.tmpdir(), `muxa-${randomUUID()}`);
  let quiet: number;
  try {
    quiet = fs.openSync(file, "wx", 0o600);
    fs.unlinkSync(file);
  } catch {
    return;
  }
  const tail = spawn("tail", ["-f", "-s", "0.1", `--pid=${process.pid}`, "/dev/fd/3"], {
    stdio: ["ignore", fd, "ignore", quiet],
  });
  fs.closeSync(quiet);
  tail.on("error", () => {});
  tail.on("exit", (code, signal) => {
    if (signal === "SIGPIPE" || code === 0) closed();
  });
  // Keeps no event loop alive; the `exit` listener ends it with muxa
  tail.unref();
  process.on("exit", () => tail.kill());
}
