import * as fs from "node:fs";
import * as path from "node:path";
import { type DirLayout, fileKey } from "../dir-layout";
import { findProcess, possibleTaskPaths } from "../process-names";
import { listLogFiles, logFileExists, readProcesses, taskLogFile } from "./files";

export { startRun } from "./files";
export { logLimitsCheck } from "./limits";
export { type CurrentRun, readCurrentRun } from "./read";

/** The full path of the log file of a task path in the Log directory `logDir` */
export function logFilePath(logDir: string, taskPath: string): string {
  return path.join(logDir, taskLogFile(taskPath));
}

/**
 * The full path of the log file of the process with this name, or with this command and no name,
 * from the processes of every run, and for log files no run lists, from the names muxa gives
 */
export function findLogFile(layout: DirLayout, nameOrCommand: string): string {
  const { logDir: dir, shortLogDir } = layout;
  const files = [
    ...new Set(
      listLogFiles(dir)
        .filter(({ part }) => part !== "copy")
        .map(({ logFile }) => logFile),
    ),
  ].sort();
  if (files.length === 0) {
    throw new Error(`No log files in ${shortLogDir}. muxa writes them when it starts processes.`);
  }

  const processes = readProcesses(dir);
  const taken = new Set(processes.map(({ taskPath }) => fileKey(taskLogFile(taskPath))));
  const unlisted = files.filter((file) => !taken.has(fileKey(file)));
  const listed = findProcess(processes, nameOrCommand);
  const file =
    (listed && taskLogFile(listed.taskPath)) ??
    possibleTaskPaths(nameOrCommand)
      .map(taskLogFile)
      .find((candidate) => unlisted.includes(candidate));
  if (file && logFileExists(path.join(dir, file))) {
    return path.join(dir, file);
  }

  const available = [
    ...processes.map(({ name }) => name),
    ...unlisted.map((name) => name.replace(/\.log$/, "")),
  ];
  throw new Error(
    `No log file for '${nameOrCommand}' in ${shortLogDir}\nAvailable processes: ${[...new Set(available)].join(", ")}`,
  );
}

/** The log files of a Log directory that `muxa clean` deletes */
export interface LogFilesToClean {
  dir: string;
  fileCount: number;
  size: number;
  /** Delete the files, and empty those that dekit holds open */
  delete(): void;
}

/** `runs`: the processes of the Log directory run, so dekit holds the log files open and muxad rotates them */
export function logFilesToClean(dir: string, runs: boolean): LogFilesToClean {
  // muxad can be writing a copy for a `.log.1` file, and its rotation fails when the copy goes
  const files = listLogFiles(dir)
    .filter(({ part }) => !(runs && part === "copy"))
    .map(({ file, part }) => ({ file, part, size: fs.statSync(file).size }));
  return {
    dir,
    fileCount: files.length,
    size: files.reduce((sum, { size }) => sum + size, 0),
    delete() {
      for (const { file, part } of files) {
        // What dekit writes into a deleted file is lost
        if (runs && part === "current") fs.truncateSync(file);
        else fs.rmSync(file, { force: true });
      }
    },
  };
}
