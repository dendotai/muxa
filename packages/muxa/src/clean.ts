import * as fs from "node:fs";
import { confirm } from "@den-ai/yeah-no";
import { dropFromLogDirList, readLogDirList, runnersDirOf } from "./dir-layout";
import { logFilesToClean } from "./log-dir";
import { runnersIn } from "./runner";
import { formatSize } from "./utils";

export async function runClean(yes: boolean): Promise<void> {
  const listed = readLogDirList();
  const gone = listed.filter((dir) => !fs.existsSync(dir));
  if (gone.length > 0) dropFromLogDirList(gone);

  const dirs = listed
    .filter((dir) => !gone.includes(dir))
    .map((dir) =>
      logFilesToClean(
        dir,
        runnersIn(runnersDirOf(dir)).some((runner) => runner.runs()),
      ),
    )
    .filter(({ fileCount }) => fileCount > 0);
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

  for (const dir of dirs) dir.delete();
  console.log(`Deleted ${total} of log files.`);
}
