import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
// biome-ignore lint/style/noRestrictedImports: the root vitest.config.ts loads this file, and `@/` names nothing there
import { dekitBinaryPath } from "../src/dekit";

/**
 * Stops the runners started under `tempDir` as `TMPDIR`: dekit keeps its list of runners there, so the
 * developer's own runners, which are in the list of the system's temporary directory, are never in it.
 * SIGTERM, because `dekit runner stop` fails once the runner's directory is deleted.
 */
export function stopRunnersOf(tempDir: string): void {
  const { stdout } = spawnSync(dekitBinaryPath(), ["runner", "list", "--json"], {
    encoding: "utf8",
    // On Linux dekit prefers XDG_RUNTIME_DIR, which checks/tests/home-of-the-run.mjs takes from the tests
    env: { ...process.env, TMPDIR: tempDir, XDG_RUNTIME_DIR: undefined },
  });
  let runners: { pid: number; running: boolean }[];
  try {
    runners = JSON.parse(stdout);
  } catch {
    // dekit cannot read what a killed run left
    return;
  }
  for (const { pid, running } of runners) {
    if (!running) continue;
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // Ended since the list
    }
  }
}

/** The same question as in checks/tests/one-temporary-directory.ts, which this package's tsconfig.json cannot import */
function hasEnded(pid: number): boolean {
  try {
    // Signal 0 only asks whether the process is there
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

/**
 * A run that is killed skips its teardown, so the next run stops the runners it left. This runs before
 * checks/tests/one-temporary-directory.ts, which deletes the same directories, and dekit's lists of runners with them.
 */
export default function stopRunnersOfKilledRuns(): void {
  const systemTempDir = os.tmpdir();
  for (const name of fs.readdirSync(systemTempDir)) {
    const [, pid] = name.match(/^test-run-(\d+)-/) ?? [];
    if (!pid || !hasEnded(Number(pid))) continue;
    const run = path.join(systemTempDir, name);
    let entries: string[];
    try {
      entries = fs.readdirSync(run);
    } catch {
      // Another project's run deleted it since the list, or it is another user's
      continue;
    }
    if (entries.some((entry) => entry.startsWith("dekit-"))) stopRunnersOf(run);
  }
}
