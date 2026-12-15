import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import { fileURLToPath } from "node:url";
import { dekitBinaryPath } from "@/dekit";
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

/** Longer than any test run, so the runners of a run going on at the same moment keep running */
const LEFTOVER_RUNNER_AGE_S = 3600;

/**
 * A test run that is killed skips every cleanup, and a runner a test started with `dekit up` has no
 * screen for muxad to watch (ADR 0014), so the next run stops the runners left in the temporary
 * directory. SIGTERM, because `dekit runner stop` fails once the runner's directory is deleted.
 */
function stopLeftoverTestRunners(): void {
  const tempRoots = [os.tmpdir(), fs.realpathSync(os.tmpdir())];
  const { stdout } = spawnSync(dekitBinaryPath(), ["runner", "list", "--json"], {
    encoding: "utf8",
  });
  let runners: { pid: number; root: string; running: boolean; started_at: number }[];
  try {
    runners = JSON.parse(stdout);
  } catch {
    return;
  }
  const oldest = Date.now() / 1000 - LEFTOVER_RUNNER_AGE_S;
  for (const { pid, root, running, started_at } of runners) {
    if (!running || started_at > oldest) continue;
    if (!tempRoots.some((tempRoot) => root.startsWith(tempRoot))) continue;
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // Ended since the list
    }
  }
}

export default function setup(): () => void {
  stopLeftoverTestRunners();
  buildMuxa();
  return failOnTestDirsInDeveloperList();
}
