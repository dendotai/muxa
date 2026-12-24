import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
// biome-ignore lint/style/noRestrictedImports: the root vitest.config.ts loads this file, and `@/` names nothing there
import { dekitBinaryPath } from "../src/dekit";
// biome-ignore lint/style/noRestrictedImports: as above
import { readLogDirList } from "../src/dir-layout";

/** Longer than any test run, so the runners of a run going on at the same moment keep running */
const LEFTOVER_RUNNER_AGE_S = 3600;

/**
 * Stops the runners started under `tempDir` as `TMPDIR`: dekit keeps its list of runners there, so the
 * developer's own runners, which are in the list of the system's temporary directory, are never in it.
 * SIGTERM, because `dekit runner stop` fails once the runner's directory is deleted.
 */
function stopRunnersOf(tempDir: string, minAgeSeconds: number): void {
  const { stdout } = spawnSync(dekitBinaryPath(), ["runner", "list", "--json"], {
    encoding: "utf8",
    env: { ...process.env, TMPDIR: tempDir },
  });
  const runners: { pid: number; running: boolean; started_at: number }[] = JSON.parse(stdout);
  const newest = Date.now() / 1000 - minAgeSeconds;
  for (const { pid, running, started_at } of runners) {
    if (!running || started_at > newest) continue;
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // Ended since the list
    }
  }
}

/** A run that is killed skips its teardown, so the next run stops the runners it left */
function stopRunnersOfKilledRuns(systemTempDir: string): void {
  for (const name of fs.readdirSync(systemTempDir)) {
    const run = path.join(systemTempDir, name);
    if (!name.startsWith("vitest-run-")) continue;
    if (fs.readdirSync(run).some((entry) => entry.startsWith("dekit-"))) {
      stopRunnersOf(run, LEFTOVER_RUNNER_AGE_S);
    }
  }
}

/**
 * This process runs with the developer's own environment, so `readLogDirList` reads the list that
 * `muxa clean` reads on this machine. A muxa that the developer or another project's tests start
 * meanwhile can add a line too, so only lines under this run's directory count.
 */
function failOnTestDirsInDeveloperList(run: string): void {
  const added = readLogDirList().filter((dir) => dir.startsWith(fs.realpathSync(run)));
  if (added.length > 0) {
    throw new Error(
      `The tests added ${added.length} temporary directories to the developer's list of Log directories, first ${added[0]}`,
    );
  }
}

/**
 * A runner outlives a muxa that a failed test killed, and one that a test started with `dekit up` has no
 * screen for muxad to watch (ADR 0014). checks/tests/one-temporary-directory.mjs runs before this and
 * deletes the run's directory after this teardown.
 */
export default function setup(): () => void {
  const run = os.tmpdir();
  stopRunnersOfKilledRuns(path.dirname(run));
  return () => {
    stopRunnersOf(run, 0);
    failOnTestDirsInDeveloperList(run);
  };
}
