import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import { fileURLToPath } from "node:url";
import { readLogDirList } from "@/dir-layout";

/** The integration tests start the built dist/index.js, so each run builds it from the current source first */
function buildMuxa(): void {
  const result = spawnSync("bun", ["run", "build"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    encoding: "utf8",
  });
  if (result.error || result.status !== 0) {
    const reason = result.error?.message ?? (result.stderr || result.stdout).trim();
    throw new Error(`muxa's build failed, so no test ran: ${reason}`);
  }
}

// This process runs with the developer's own environment, so `readLogDirList` reads the list
// `muxa clean` reads on this machine. A muxa the developer starts meanwhile can add a line too,
// so only lines under the temporary directory, where tests make theirs, count
function failOnTestDirsInDeveloperList(): () => void {
  const before = new Set(readLogDirList());
  const tempRoots = [os.tmpdir(), fs.realpathSync(os.tmpdir())];
  return () => {
    const added = readLogDirList().filter(
      (dir) => !before.has(dir) && tempRoots.some((root) => dir.startsWith(root)),
    );
    if (added.length > 0) {
      throw new Error(
        `The tests added ${added.length} temporary directories to the developer's list of Log directories, first ${added[0]}`,
      );
    }
  };
}

export default function setup(): () => void {
  buildMuxa();
  return failOnTestDirsInDeveloperList();
}
