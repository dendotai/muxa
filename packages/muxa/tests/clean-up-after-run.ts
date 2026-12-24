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
    // On Linux dekit prefers XDG_RUNTIME_DIR, which checks/tests/home-of-the-run.mjs takes from the tests
    env: { ...process.env, TMPDIR: tempDir, XDG_RUNTIME_DIR: undefined },
  });
  let runners: { pid: number; running: boolean; started_at: number }[];
  try {
    runners = JSON.parse(stdout);
  } catch {
    // dekit cannot read what a killed run left
    return;
  }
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
export function stopRunnersOfKilledRuns(systemTempDir: string): void {
  for (const name of fs.readdirSync(systemTempDir)) {
    const run = path.join(systemTempDir, name);
    if (!name.startsWith("vitest-run-")) continue;
    let entries: string[];
    try {
      entries = fs.readdirSync(run);
    } catch {
      // Another project's run deleted it since the list, or it is another user's
      continue;
    }
    if (entries.some((entry) => entry.startsWith("dekit-"))) {
      stopRunnersOf(run, LEFTOVER_RUNNER_AGE_S);
    }
  }
}

/** Where dekit keeps the list of recent projects, and the tasks of each runner that it saved */
function dekitDataDir(): string {
  const { DEKIT_DATA_DIR, XDG_DATA_HOME } = process.env;
  return (
    DEKIT_DATA_DIR || path.join(XDG_DATA_HOME || path.join(os.homedir(), ".local/share"), "dekit")
  );
}

/**
 * A program that a test starts with an environment of its own can still find the developer's home. This
 * runs after checks/tests/home-of-the-run.mjs gave that home back. The developer and other projects' tests
 * write there meanwhile too, so only what names this run's directory counts.
 */
function failOnTestDirsInDeveloperHome(run: string): void {
  const real = fs.realpathSync(run);
  const startedAt = fs.statSync(run).birthtimeMs;
  const data = dekitDataDir();
  const files = [
    path.join(data, "recent.json"),
    ...(fs.existsSync(path.join(data, "saved"))
      ? fs.readdirSync(path.join(data, "saved")).map((name) => path.join(data, "saved", name))
      : []),
  ];
  const named = [
    ...readLogDirList().filter((dir) => dir.startsWith(real)),
    ...files.filter((file) => {
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      return stat && stat.mtimeMs >= startedAt && fs.readFileSync(file, "utf8").includes(real);
    }),
  ];
  if (named.length > 0) {
    throw new Error(
      `The tests wrote to the developer's home, in ${named.length} places, first ${named[0]}`,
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
    failOnTestDirsInDeveloperHome(run);
  };
}
