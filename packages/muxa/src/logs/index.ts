import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { dirLayout } from "../dir-layout";
import { findLogFile, readCurrentRun } from "../log-dir";
import { readSettings, resolveLogLimits } from "../settings";
import { formatSize } from "../utils";

export { offerLogsLine } from "./line";

/**
 * The codes of a terminal (ECMA-48): a string such as a title, a control sequence, another escape
 * sequence, or a control character that is not a tab. Node's `stripVTControlCharacters` leaves some
 * of them, takes text with others, and differs between Node versions.
 */
const TERMINAL_CODE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escape codes are control characters
  /\x1b[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)|(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]|\x1b[ -/]*[0-~]|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;

// biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escape codes are control characters
const isColor = (code: string) => /^\x1b\[[\d:;]*m$/.test(code);
const toPlainText = (text: string) => text.replace(TERMINAL_CODE, "");
/** Another code would move the cursor or change the terminal */
const keepColors = (text: string) =>
  text.replace(TERMINAL_CODE, (code) => (isColor(code) ? code : ""));

const ERASE_LINE = "\x1b[2K";

/** A line with no line end for this long can be a question, or the last words of a process */
const UNFINISHED_LINE_MS = 2000;

/**
 * Print the output of a process since its last start line. With `follow`, it prints on until a
 * signal stops muxa.
 */
export async function printLog(cwd: string, nameOrCommand: string, follow = false): Promise<void> {
  const layout = dirLayout(cwd);
  const file = findLogFile(layout, nameOrCommand);
  const run = await readCurrentRun(
    file,
    follow
      ? {
          maxSize: resolveLogLimits(layout, readSettings(layout)).maxSizePerProcess,
          onLost: (size) =>
            console.error(
              `muxa: ${formatSize(size)} of ${nameOrCommand}'s output was lost while the reader stopped`,
            ),
        }
      : undefined,
  );
  if (run.empty) {
    // On stderr, so a pipe gets only the output of the process
    console.error(
      `The log of '${nameOrCommand}' is empty. muxa empties logs to keep them under logs.maxSizeTotal.`,
    );
    if (!follow) return;
  }

  const out = process.stdout;
  // A reader that has enough, such as `head`, closes the pipe
  out.on("error", (error: NodeJS.ErrnoException) => {
    process.exit(error.code === "EPIPE" ? 0 : 1);
  });

  const lines = new LineFormatter(out.isTTY ? keepColors : toPlainText);
  const write = async (text: string) => {
    if (text && !out.write(text)) await once(out, "drain");
  };
  for (const bytes of run.output()) await write(lines.add(bytes));
  if (!run.newOutput) {
    await write(lines.end());
    return;
  }

  const checkReader = exitWhenReaderCloses();
  let showUnfinishedAt = Date.now() + UNFINISHED_LINE_MS;
  for await (const bytes of run.newOutput) {
    await write(lines.add(bytes));
    if (bytes.length > 0) {
      showUnfinishedAt = Date.now() + UNFINISHED_LINE_MS;
      continue;
    }
    checkReader();
    if (Date.now() >= showUnfinishedAt) {
      await write(lines.unfinished());
      showUnfinishedAt = Infinity;
    }
  }
}

/**
 * Exit with 0 when the reader of a pipe or socket on stdout, such as `grep -m1`, closes it while
 * muxa has nothing to write, because a write is the only other way muxa learns of it (`EPIPE`).
 * Returns the check to run each time muxa finds no new output.
 */
function exitWhenReaderCloses(): () => void {
  const stdout = fs.fstatSync(1);
  if (stdout.isFIFO() && process.platform === "linux") {
    exitWithTail();
    return () => {};
  }
  if (!stdout.isFIFO() && !stdout.isSocket()) return () => {};
  return () => {
    try {
      fs.writeSync(1, "");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EPIPE") process.exit(0);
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
function exitWithTail(): void {
  const file = path.join(os.tmpdir(), `muxa-${randomUUID()}`);
  let quiet: number;
  try {
    quiet = fs.openSync(file, "wx", 0o600);
    fs.unlinkSync(file);
  } catch {
    return;
  }
  const tail = spawn("tail", ["-f", "-s", "0.1", `--pid=${process.pid}`, "/dev/fd/3"], {
    stdio: ["ignore", 1, "ignore", quiet],
  });
  fs.closeSync(quiet);
  tail.on("error", () => {});
  tail.on("exit", (code, signal) => {
    if (signal === "SIGPIPE" || code === 0) process.exit(0);
  });
  // Keeps no event loop alive; the `exit` listener ends it with muxa
  tail.unref();
  process.on("exit", () => tail.kill());
}

/** Makes the text to print from the bytes of a log file, line by line */
class LineFormatter {
  private readonly decoder = new StringDecoder("utf8");
  private rest = "";
  /** What `unfinished` gave of the line in `rest` */
  private shown = "";

  constructor(private readonly format: (text: string) => string) {}

  /** The lines that end in `bytes` */
  add(bytes: Buffer): string {
    const lines = this.decoder.write(bytes).split("\n");
    lines[0] = this.rest + lines[0];
    this.rest = lines.pop() ?? "";
    return lines.map((line) => `${this.notShown(line)}\n`).join("");
  }

  /** What is new in the line that has no end yet */
  unfinished(): string {
    const line = this.rest;
    if (toPlainText(lastState(line)) === "") return "";
    const text = this.notShown(line);
    this.shown = this.format(lastState(line));
    return text;
  }

  /** The line that never ended */
  end(): string {
    this.rest += this.decoder.end();
    return this.rest && `${this.notShown(this.rest)}\n`;
  }

  private notShown(line: string): string {
    const text = this.format(lastState(line));
    const shown = this.shown;
    this.shown = "";
    return text.startsWith(shown) ? text.slice(shown.length) : `\n${text}`;
  }
}

/** A progress line goes back to its start, or erases itself, before each new state */
function lastState(line: string): string {
  const erased = line.lastIndexOf(ERASE_LINE);
  const text = erased < 0 ? line : line.slice(erased + ERASE_LINE.length);
  // biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escape codes are control characters
  const states = text.split(/\r|\x1b\[1?G/);
  let last = states.length - 1;
  while (last > 0 && !changesLine(states[last] ?? "")) last--;
  return colorsAtEnd(states.slice(0, last)) + states.slice(last).join("");
}

/** The colors that the text of `states` leaves on */
function colorsAtEnd(states: string[]): string {
  const codes = (states.join("").match(TERMINAL_CODE) ?? []).filter(isColor);
  return codes
    .slice(Math.max(codes.lastIndexOf("\x1b[0m"), codes.lastIndexOf("\x1b[m"), 0))
    .join("");
}

function changesLine(state: string): boolean {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escape codes are control characters
  return /\x1b\[[01]?K/.test(state) || toPlainText(state) !== "";
}
