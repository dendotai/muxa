import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
// biome-ignore lint/style/noRestrictedImports: the root vitest.config.ts loads this file, and `@/` names nothing there
import { readLogDirList } from "../src/dir-layout";
import { stopRunnersOf } from "./stop-runners-of-killed-runs";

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
 * screen for muxad to watch (ADR 0014). checks/tests/one-temporary-directory.ts runs before this and
 * deletes the run's directory after this teardown.
 */
export default function setup(): () => void {
  const run = os.tmpdir();
  return () => {
    stopRunnersOf(run);
    failOnTestDirsInDeveloperHome(run);
  };
}
