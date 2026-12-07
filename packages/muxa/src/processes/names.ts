import { createHash } from "node:crypto";
import { fileKey, MAX_FILE_NAME_LENGTH } from "../dir-layout";
import { mprocsModeTabName } from "../shell";

/** dekit names a log file after the tab name, one ASCII character for each of its characters */
const MAX_TAB_NAME_LENGTH = MAX_FILE_NAME_LENGTH;

/** The names and files of one process */
export interface ProcessNames {
  /** The name as the user typed it, or the command */
  typed: string;
  /** `typed` cut to a length a log file name can hold, with a suffix when it would share a log file (ADR 0007) */
  tabName: string;
  /** The dekit.yaml task path, which names the log file */
  taskPath: string;
}

/** A process of a list or of the runner: its name as typed, or its command, and its task path */
export interface NamedProcess {
  name: string;
  taskPath: string;
}

/**
 * Each process with its names and files, from its name as typed or its command. `processes` are in
 * the order dekit gets them: dekit numbers names and paths across the whole list. The log files of
 * `running`, the processes of the runner this start joins, are taken (ADR 0007).
 */
export function nameProcesses<T extends Pick<ProcessNames, "typed">>(
  processes: T[],
  running: NamedProcess[] = [],
): (T & ProcessNames)[] {
  const tabNameOf = separateLogFiles(
    processes.map(({ typed }) => typed),
    running,
  );
  const taskPathOf = taskPathNamer();
  return processes.map((process) => {
    const tabName = tabNameOf(process.typed);
    return { ...process, tabName, taskPath: taskPathOf(tabName) };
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
 * The task paths a process with this name or this command can have, most likely first, for a log
 * file that no list of processes names
 */
export function possibleTaskPaths(nameOrCommand: string): string[] {
  return possibleTabNames(nameOrCommand)
    .flatMap((tabName) => [withSuffix(nameOrCommand, tabName), tabName])
    .map(taskPathOf);
}

/** Each name that comes more than once in `names`, in the order of its second time */
export function duplicateNames(names: string[]): string[] {
  return [...new Set(names.filter((name, i) => names.indexOf(name) !== i))];
}

/**
 * The tab names, without a suffix, that a process with this name or this command can have, in this
 * version of muxa and in the versions that passed dekit its commands with `--names`
 */
function possibleTabNames(typed: string): string[] {
  const mprocsName = mprocsModeTabName(typed);
  const listed = typed.replaceAll(",", " ").slice(0, MAX_TAB_NAME_LENGTH);
  return [...new Set([typed.slice(0, MAX_TAB_NAME_LENGTH), typed, mprocsName, listed])];
}

/**
 * The tab name of each typed name: the name cut to a length a log file name can hold, with a suffix
 * when it would give the log file of another name (ADR 0007)
 */
function separateLogFiles(
  typedNames: string[],
  running: NamedProcess[],
): (typed: string) => string {
  const cut = (typed: string) => typed.slice(0, MAX_TAB_NAME_LENGTH);
  const clashing = clashingNames(
    typedNames.map((typed) => [typed, cut(typed)]),
    running,
  );
  for (let length = 3; ; length++) {
    const tabNameOf = (typed: string) =>
      clashing.has(typed) ? withSuffix(typed, cut(typed), length) : cut(typed);
    // A longer suffix is for a name that happens to equal one with a suffix
    const named = typedNames.map((typed): [string, string] => [typed, tabNameOf(typed)]);
    if (clashingNames(named, running).size === 0) {
      return tabNameOf;
    }
  }
}

/**
 * The typed names that cannot keep their tab name, because another name keeps it or its log file.
 * A running process keeps its log file, and so does the same name as typed in this start.
 */
function clashingNames(
  names: [typed: string, tabName: string][],
  running: NamedProcess[],
): Set<string> {
  const numberedOf = taskPathNamer();
  // Each running process keeps its log file, also when two running processes share one
  const runningKeepers = new Map<string, Set<string>>();
  for (const { name, taskPath } of running) {
    const key = fileClaim(taskPath);
    runningKeepers.set(key, (runningKeepers.get(key) ?? new Set()).add(name));
  }
  const claims = names.flatMap(([typed, tabName]) => {
    const taskPath = taskPathOf(tabName);
    const rank = typed === taskPath ? 0 : typed === tabName ? 1 : 2;
    const keys = [`tab ${tabName}`, fileClaim(taskPath), fileClaim(numberedOf(tabName))];
    return keys.map((key) => ({ typed, key, rank }));
  });
  const keepers = new Map<string, string>();
  for (const { typed, key } of [...claims].sort((a, b) => a.rank - b.rank)) {
    if (!keepers.has(key)) keepers.set(key, typed);
  }
  const keeps = ({ typed, key }: { typed: string; key: string }) =>
    runningKeepers.get(key)?.has(typed) ?? keepers.get(key) === typed;
  return new Set(claims.filter((claim) => !keeps(claim)).map(({ typed }) => typed));
}

function fileClaim(taskPath: string): string {
  return `file ${fileKey(taskPath)}`;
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

/** The task path of a process with this tab name and no other process beside it */
function taskPathOf(tabName: string): string {
  return taskPathNamer()(tabName);
}

/**
 * Names the task path of each process it gets, in the order dekit gets them, as dekit names it:
 * dekit numbers duplicate names, turns each name into a path, and numbers duplicate paths. The
 * task path has no dots at its ends and does not end with `.log`, so its log file name has a
 * single `.log`.
 */
function taskPathNamer(): (tabName: string) => string {
  const names = new Set<string>();
  const paths = new Set<string>();
  return (tabName) => {
    const name = firstFree(names, tabName, (n) => `${tabName} (${n})`);
    const base = name.replace(/[^A-Za-z0-9\-_.]/gu, "_") || "task";
    const taskPath = firstFree(paths, base, (n) => `${base}-${n}`);
    return (taskPath.replace(/^\.+|\.+$/g, "") || "task").replace(/(\.log)+$/, "");
  };
}

/** Adds `base` to `taken`, or the first free `numbered` form of it, and returns the one added. */
function firstFree(taken: Set<string>, base: string, numbered: (n: number) => string): string {
  let candidate = base;
  for (let n = 2; taken.has(candidate); n++) candidate = numbered(n);
  taken.add(candidate);
  return candidate;
}
