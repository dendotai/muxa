import * as fs from "node:fs";
import type { CommandContext } from "./command-context";
import { dropFromLogDirList, readLogDirList, runnersDirOf } from "./dir-layout";
import { logFilesToClean } from "./log-dir";
import { runnersIn } from "./runner";
import { formatSize } from "./utils";

/** Delete the log files of every directory where muxa ran, and return muxa's exit code */
export async function runClean(
  { ask, output, interactive, dekit }: CommandContext,
  yes: boolean,
): Promise<number> {
  const listed = readLogDirList();
  const gone = listed.filter((dir) => !fs.existsSync(dir));
  if (gone.length > 0) dropFromLogDirList(gone);

  const dirs = listed
    .filter((dir) => !gone.includes(dir))
    .map((dir) =>
      logFilesToClean(
        dir,
        runnersIn(runnersDirOf(dir), dekit).some((runner) => runner.runs()),
      ),
    )
    .filter(({ fileCount }) => fileCount > 0);
  if (dirs.length === 0) {
    output.log("No log files to delete.");
    return 0;
  }

  const sizes = dirs.map(({ size }) => formatSize(size));
  const width = Math.max(...sizes.map((size) => size.length));
  dirs.forEach(({ dir }, i) => {
    output.log(`${(sizes[i] ?? "").padStart(width)}  ${dir}`);
  });
  const total = formatSize(dirs.reduce((sum, { size }) => sum + size, 0));

  if (!yes) {
    if (!interactive) {
      throw new Error(
        "muxa clean cannot ask before it deletes, because its input is not a terminal. To delete with no question, run: muxa clean -y",
      );
    }
    if (!(await ask(`Delete ${total} of log files?`, { default: false }))) return 1;
  }

  for (const dir of dirs) dir.delete();
  output.log(`Deleted ${total} of log files.`);
  return 0;
}
