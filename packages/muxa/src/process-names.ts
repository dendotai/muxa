import { createHash } from "node:crypto";
import { MAX_FILE_NAME_LENGTH } from "./folder-layout";
import { escapeShellCommand, needsShellWrapping } from "./shell";

/** dekit names a log file after the tab name, one ASCII character for each of its characters */
const MAX_TAB_NAME_LENGTH = MAX_FILE_NAME_LENGTH;

/** The names and files of one process */
export interface ProcessName {
  /** The name as the user typed it, or the command */
  typed: string;
  /** `typed` cut to a length a log file name can hold, with a suffix when it would share a log file (ADR 0007) */
  tabName: string;
  /** The log file name, inside the log folder */
  logFile: string;
  /** The dekit.yaml task path: the log file name without `.log` */
  taskPath: string;
}

/** A process to find by a name typed later: its name as typed, or its command, and its task path */
export interface NamedProcess {
  name: string;
  taskPath: string;
}

/**
 * Each process with its names and files, from its name as typed or its command. `processes` are in
 * the order dekit gets them: dekit numbers names and paths across the whole list.
 */
export function nameProcesses<T extends Pick<ProcessName, "typed">>(
  processes: T[],
): (T & ProcessName)[] {
  const tabNameOf = separateLogFiles(processes.map(({ typed }) => typed));
  const logFileOf = logFileNamer();
  return processes.map((process) => {
    const tabName = tabNameOf(process.typed);
    const logFile = logFileOf(tabName);
    return { ...process, tabName, logFile, taskPath: logFile.replace(/\.log$/, "") };
  });
}

/** The process with this name, this command, or this name in the process list */
export function findProcess<T extends NamedProcess>(
  processes: T[],
  nameOrCommand: string,
): T | undefined {
  const named = (name: string) =>
    [
      processes.filter((process) => process.name === name),
      processes.filter((process) => possibleTabNames(process.name).includes(name)),
      processes.filter(
        (process) => hasSuffix(name, process.name) && taskPathOf(name) === process.taskPath,
      ),
    ].find((matches) => matches.length > 0) ?? [];

  const matches = named(nameOrCommand);
  if (matches.length > 1) {
    throw new Error(
      `${matches.length} processes are named '${nameOrCommand}'. Start each with its own name.`,
    );
  }
  if (matches[0]) return matches[0];

  // dekit adds a number to a duplicate name
  const [, name, number] = /^(.+) \((\d+)\)$/s.exec(nameOrCommand) ?? [];
  return name ? named(name)[Number(number) - 1] : undefined;
}

/**
 * The log files a process with this name or this command can have, most likely first, for a log
 * file that no list of processes names
 */
export function possibleLogFiles(nameOrCommand: string): string[] {
  return possibleTabNames(nameOrCommand)
    .flatMap((tabName) => [withSuffix(nameOrCommand, tabName), tabName])
    .map(logFileName);
}

/** Two files with one key are one file: the file system of macOS takes `Web.log` and `web.log` for one */
export function fileKey(file: string): string {
  return process.platform === "darwin" ? file.toLowerCase() : file;
}

/**
 * The tab names, without a suffix, that a process with this name or this command can have, in this
 * version of muxa and in the versions that passed dekit its commands with `--names`
 */
function possibleTabNames(typed: string): string[] {
  const command = needsShellWrapping(typed) ? `sh -c '${escapeShellCommand(typed)}'` : typed;
  const listed = typed.replaceAll(",", " ").slice(0, MAX_TAB_NAME_LENGTH);
  return [...new Set([typed.slice(0, MAX_TAB_NAME_LENGTH), typed, command, listed])];
}

/**
 * The tab name of each typed name: the name cut to a length a log file name can hold, with a suffix
 * when it would give the log file of another name (ADR 0007)
 */
function separateLogFiles(typedNames: string[]): (typed: string) => string {
  const cut = (typed: string) => typed.slice(0, MAX_TAB_NAME_LENGTH);
  const clashing = clashingNames(typedNames.map((typed) => [typed, cut(typed)]));
  for (let length = 3; ; length++) {
    const tabNameOf = (typed: string) =>
      clashing.has(typed) ? withSuffix(typed, cut(typed), length) : cut(typed);
    // A longer suffix is for a name that happens to equal one with a suffix
    if (clashingNames(typedNames.map((typed) => [typed, tabNameOf(typed)])).size === 0) {
      return tabNameOf;
    }
  }
}

/** The typed names that cannot keep their tab name, because another name keeps it or its log file */
function clashingNames(names: [typed: string, tabName: string][]): Set<string> {
  const numberedOf = logFileNamer();
  const claims = names.flatMap(([typed, tabName]) => {
    const file = logFileName(tabName);
    const rank = `${typed}.log` === file ? 0 : typed === tabName ? 1 : 2;
    const keys = [
      `tab ${tabName}`,
      `file ${fileKey(file)}`,
      `file ${fileKey(numberedOf(tabName))}`,
    ];
    return keys.map((key) => ({ typed, key, rank }));
  });
  const keepers = new Map<string, string>();
  for (const { typed, key } of [...claims].sort((a, b) => a.rank - b.rank)) {
    if (!keepers.has(key)) keepers.set(key, typed);
  }
  return new Set(
    claims.filter(({ typed, key }) => keepers.get(key) !== typed).map(({ typed }) => typed),
  );
}

function withSuffix(typed: string, tabName: string, length = 3): string {
  const suffix = `-${suffixHash(typed).slice(-length)}`;
  return tabName.slice(0, MAX_TAB_NAME_LENGTH - suffix.length) + suffix;
}

/** Whether `tabName` is a name with the suffix of `typed` */
function hasSuffix(tabName: string, typed: string): boolean {
  const suffix = /-([a-z0-9]{3,})$/.exec(tabName)?.[1];
  return suffix !== undefined && suffixHash(typed).endsWith(suffix);
}

function suffixHash(typed: string): string {
  return BigInt(`0x${createHash("sha256").update(typed).digest("hex")}`).toString(36);
}

/** The log file of a process with this tab name and no other process beside it */
function logFileName(tabName: string): string {
  return logFileNamer()(tabName);
}

function taskPathOf(tabName: string): string {
  return logFileName(tabName).replace(/\.log$/, "");
}

/**
 * Names the log file of each process it gets, in the order dekit gets them, as dekit names it:
 * dekit numbers duplicate names, turns each name into a path, numbers duplicate paths, and names
 * the file after the path, without dots at its ends and without a `.log` of its own.
 */
function logFileNamer(): (tabName: string) => string {
  const names = new Set<string>();
  const paths = new Set<string>();
  return (tabName) => {
    const name = firstFree(names, tabName, (n) => `${tabName} (${n})`);
    const base = name.replace(/[^A-Za-z0-9\-_.]/gu, "_") || "task";
    const taskPath = firstFree(paths, base, (n) => `${base}-${n}`);
    const file = `${taskPath.replace(/^\.+|\.+$/g, "") || "task"}.log`;
    return file.replace(/(\.log)+$/, ".log");
  };
}

/** Adds `base` to `taken`, or the first free `numbered` form of it, and returns the one added. */
function firstFree(taken: Set<string>, base: string, numbered: (n: number) => string): string {
  let candidate = base;
  for (let n = 2; taken.has(candidate); n++) candidate = numbered(n);
  taken.add(candidate);
  return candidate;
}
