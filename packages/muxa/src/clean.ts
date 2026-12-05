import * as fs from "node:fs";
import * as path from "node:path";
import { confirm } from "@den-ai/yeah-no";
import { dropFromLogDirList, readLogDirList, runnersDirOf } from "./dir-layout";
import { LOG_FILE_NAME } from "./log-files";
import { runnersIn } from "./runner";
import { formatSize } from "./utils";

interface LogDir {
  dir: string;
  /** Its processes run, so dekit holds the `.log` files open and muxad rotates them */
  runs: boolean;
  files: { file: string; size: number }[];
  size: number;
}

function readLogDir(dir: string): LogDir {
  const runs = runnersIn(runnersDirOf(dir)).some((runner) => runner.runs());
  const files = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => {
      const [, , older] = LOG_FILE_NAME.exec(entry.name) ?? [];
      // muxad can be writing a `.log.1.tmp` file, and its rotation fails when the file goes
      return entry.isFile() && LOG_FILE_NAME.test(entry.name) && !(runs && older === ".1.tmp");
    })
    .map((entry) => {
      const file = path.join(dir, entry.name);
      return { file, size: fs.statSync(file).size };
    });
  return { dir, runs, files, size: files.reduce((sum, { size }) => sum + size, 0) };
}

export async function runClean(yes: boolean): Promise<void> {
  const listed = readLogDirList();
  const gone = listed.filter((dir) => !fs.existsSync(dir));
  if (gone.length > 0) dropFromLogDirList(gone);

  const dirs = listed
    .filter((dir) => !gone.includes(dir))
    .map((dir) => readLogDir(dir))
    .filter(({ files }) => files.length > 0);
  if (dirs.length === 0) {
    console.log("No log files to delete.");
    return;
  }

  const sizes = dirs.map(({ size }) => formatSize(size));
  const width = Math.max(...sizes.map((size) => size.length));
  dirs.forEach(({ dir }, i) => {
    console.log(`${(sizes[i] ?? "").padStart(width)}  ${dir}`);
  });
  const total = formatSize(dirs.reduce((sum, { size }) => sum + size, 0));

  if (!yes) {
    if (!process.stdin.isTTY) {
      throw new Error(
        "muxa clean cannot ask before it deletes, because its input is not a terminal. To delete with no question, run: muxa clean -y",
      );
    }
    if (!(await confirm(`Delete ${total} of log files?`, { default: false }))) process.exit(1);
  }

  for (const { runs, files } of dirs) {
    for (const { file } of files) {
      // What dekit writes into a deleted file is lost
      if (runs && file.endsWith(".log")) fs.truncateSync(file);
      else fs.rmSync(file, { force: true });
    }
  }
  console.log(`Deleted ${total} of log files.`);
}
