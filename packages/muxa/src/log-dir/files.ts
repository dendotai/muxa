import * as fs from "node:fs";
import * as path from "node:path";
import { type DirLayout, ensureMuxaDir, fileKey } from "../dir-layout";

/** The process of each log file, in a file beside them: a log file's name alone does not give the process's name */
const PROCESSES_FILE = "processes.json";

/** `startRun` ends it with `\n` alone; the same text in a process's output ends with `\r\n` */
const START_LINE = /(?<=\n)=== muxa started \d{4}-\d\d-\d\d \d\d:\d\d:\d\d[+-]\d\d:\d\d ===(?=\n)/g;

/** A log file, its older part, or the copy for the older part that a killed rotation left */
const LOG_FILE_NAME = /^(.*\.log)(\.1(?:\.tmp)?)?$/s;

export const CHUNK = 64 * 1024;

/** A process in `processes.json`: its name as the user typed it, or its command, and its log file */
interface ProcessesFileEntry {
  name: string;
  file: string;
}

/** A process of a start, as `startRun` takes it */
export interface StartedProcess {
  /** The name as typed, or the command */
  typed: string;
  taskPath: string;
}

/** A process of `processes.json`, as `findProcess` takes it */
export interface LoggedProcess {
  name: string;
  taskPath: string;
}

/** A file of a Log directory */
export interface LogDirFile {
  /** The full path */
  file: string;
  /** The log file of its process, inside the Log directory */
  logFile: string;
  /** `current`: the log file; `older`: its `.log.1` file; `copy`: the copy for the `.log.1` file that a rotation writes */
  part: "current" | "older" | "copy";
}

/** The log file name of a task path: muxa names each log file `<task path>.log` */
export function taskLogFile(taskPath: string): string {
  return `${taskPath}.log`;
}

/** The older part of a log file, which a Rotation writes */
export function olderPart(file: string): string {
  return `${file}.1`;
}

/** The copy that a Rotation writes before it renames it to the older part */
export function rotationCopy(file: string): string {
  return `${olderPart(file)}.tmp`;
}

/** The log files of `dir` with their older parts and copies, and no other file */
export function listLogFiles(dir: string): LogDirFile[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry): LogDirFile[] => {
    const [, logFile, older] = LOG_FILE_NAME.exec(entry.name) ?? [];
    if (!entry.isFile() || logFile === undefined) return [];
    const part = older === undefined ? "current" : older === ".1" ? "older" : "copy";
    return [{ file: path.join(dir, entry.name), logFile, part }];
  });
}

/**
 * Start a run in the log file of each process: a start line, after the output of earlier runs.
 * `started` are in the order dekit gets them. `processes.json` keeps the process at each task path
 * of `beside`, also when it has the name of a started one. Returns the paths of the log files.
 */
export function startRun(
  layout: DirLayout,
  started: StartedProcess[],
  beside: string[] = [],
): string[] {
  const dir = layout.logDir;
  ensureMuxaDir(layout);
  fs.mkdirSync(dir, { recursive: true });

  const processes = started.map(
    ({ typed, taskPath }): ProcessesFileEntry => ({ name: typed, file: taskLogFile(taskPath) }),
  );
  const earlier = readProcesses(dir)
    .map(({ name, taskPath }) => ({ name, taskPath, file: taskLogFile(taskPath) }))
    .filter(
      (old) =>
        logFileExists(path.join(dir, old.file)) &&
        !processes.some(
          ({ name, file }) =>
            (name === old.name && !beside.includes(old.taskPath)) ||
            fileKey(file) === fileKey(old.file),
        ),
    )
    .map(({ name, file }): ProcessesFileEntry => ({ name, file }));
  const startLine = `=== muxa started ${localDateTime(new Date())} ===\n`;
  const opened: number[] = [];
  try {
    // All files open before the first write, so an unwritable one leaves the others as they were
    for (const { file } of processes) opened.push(fs.openSync(path.join(dir, file), "a+"));
    fs.writeFileSync(path.join(dir, PROCESSES_FILE), JSON.stringify([...processes, ...earlier]));
    for (const fd of opened) fs.appendFileSync(fd, endsMidLine(fd) ? `\n${startLine}` : startLine);
  } finally {
    for (const fd of opened) fs.closeSync(fd);
  }
  return processes.map(({ file }) => path.join(dir, file));
}

/**
 * The size of an open log file and the offset of its last start line, if it has one. It reads from
 * the end, because a log file can be too large for memory.
 */
export function lastStartLineOffset(fd: number): { size: number; offset?: number } {
  const OVERLAP = 128; // More than a start line, which can begin in one chunk and end in the next
  const { size } = fs.fstatSync(fd);
  for (let end = size; end > 0; end -= CHUNK) {
    const start = Math.max(0, end - CHUNK - OVERLAP);
    const bytes = Buffer.alloc(end - start);
    const length = fs.readSync(fd, bytes, 0, bytes.length, start);
    // In latin1 a byte is a character, so an index is an offset; the first line of the file gets a `\n` before it
    const text = (start === 0 ? "\n" : "") + bytes.toString("latin1", 0, length);
    const last = [...text.matchAll(START_LINE)].pop();
    if (last) return { size, offset: start + last.index - (start === 0 ? 1 : 0) };
  }
  return { size };
}

/** Copy an open file from `offset` to its end, and return the offset of the end */
export function copyFrom(from: number, offset: number, to: number): number {
  const chunk = Buffer.alloc(CHUNK);
  let length = fs.readSync(from, chunk, 0, chunk.length, offset);
  while (length > 0) {
    fs.appendFileSync(to, chunk.subarray(0, length));
    offset += length;
    length = fs.readSync(from, chunk, 0, chunk.length, offset);
  }
  return offset;
}

/**
 * The processes of the last run and of earlier runs with a log file in `dir`, or none when muxa cannot tell
 */
export function readProcesses(dir: string): LoggedProcess[] {
  try {
    const processes: unknown = JSON.parse(fs.readFileSync(path.join(dir, PROCESSES_FILE), "utf-8"));
    if (!Array.isArray(processes)) return [];
    return processes
      .filter(isProcessesFileEntry)
      .map(({ name, file }) => ({ name, taskPath: file.replace(/\.log$/, "") }));
  } catch {
    return [];
  }
}

function isProcessesFileEntry(value: unknown): value is ProcessesFileEntry {
  const process = value as Partial<ProcessesFileEntry> | null;
  return typeof process?.name === "string" && typeof process.file === "string";
}

/** Whether a log file exists, or at least its older part */
export function logFileExists(file: string): boolean {
  return fs.existsSync(file) || fs.existsSync(olderPart(file));
}

export function openIfExists(file: string): number | undefined {
  try {
    return fs.openSync(file, "r");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export function fileId(file: number | string | undefined): number | undefined {
  if (file === undefined) return undefined;
  return typeof file === "number"
    ? fs.fstatSync(file).ino
    : fs.statSync(file, { throwIfNoEntry: false })?.ino;
}

/** A process that was killed can leave its last line without a line end. */
function endsMidLine(fd: number): boolean {
  const { size } = fs.fstatSync(fd);
  if (size === 0) return false;
  const last = Buffer.alloc(1);
  fs.readSync(fd, last, 0, 1, size - 1);
  return last.toString() !== "\n";
}

/** As `date --rfc-3339=seconds` prints it */
function localDateTime(date: Date): string {
  const minutesFromUtc = -date.getTimezoneOffset();
  const atOffset = (ms: number, offset: number) => new Date(ms + offset * 60_000).toISOString();
  const local = atOffset(date.getTime(), minutesFromUtc).slice(0, 19).replace("T", " ");
  const offset = atOffset(0, Math.abs(minutesFromUtc)).slice(11, 16);
  return `${local}${minutesFromUtc < 0 ? "-" : "+"}${offset}`;
}
