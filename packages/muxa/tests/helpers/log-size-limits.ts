import * as fs from "node:fs";
import * as path from "node:path";
import {
  cleanupFixture,
  createRootPackageWorkspace,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { quit, runInTerminal } from "@tests/helpers/terminal-runner";
import { expect } from "vitest";

export const START_LINE = "=== muxa started 2026-01-31 09:30:00+01:00 ===\n".length;
export const KB = 1024;
export const MB = 1024 * KB;

// Folders a test made, deleted after it by `deleteCreated` in each test file's `afterEach`
let created: string[] = [];

export function deleteCreated() {
  created.forEach(cleanupFixture);
  created = [];
}

export function createProject(logs?: { maxSizePerProcess?: string; maxSizeTotal?: string }) {
  const cwd = createRootPackageWorkspace(logs && { muxa: { logs } });
  created.push(cwd);
  const dir = path.join(cwd, ".muxa", "logs");
  fs.mkdirSync(dir, { recursive: true });
  return { cwd, dir };
}

/** A folder with no package.json, in a home folder of its own */
export function createHome(settings?: { logs: { maxSizeTotal: string } }) {
  const home = fs.realpathSync(createTempWorkspace());
  created.push(home);
  const cwd = path.join(home, "work");
  fs.mkdirSync(cwd);
  const logs = path.join(home, ".local", "state", "muxa", "logs");
  const dir = path.join(logs, cwd.slice(1).replaceAll("_", "__").replaceAll("/", "_"));
  fs.mkdirSync(dir, { recursive: true });
  if (settings) {
    fs.mkdirSync(path.join(home, ".config", "muxa"), { recursive: true });
    fs.writeFileSync(path.join(home, ".config", "muxa", "settings.json"), JSON.stringify(settings));
  }
  return { cwd, dir, logs, env: { HOME: home, XDG_STATE_HOME: "", XDG_CONFIG_HOME: "" } };
}

/** A file of this size, with no content on the disk; `age` orders files by their last change */
export function writeLog(file: string, size: number, age = 0) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "");
  fs.truncateSync(file, size);
  const changed = Date.now() / 1000 - 60 * age;
  fs.utimesSync(file, changed, changed);
}

/** In a log file, where a pseudo-terminal ends a line with \r\n, and on macOS now and then with \r\r\n */
export const LINE = 101;

/** A command that prints one number on each line */
export const numbers = (from: number, to: number) =>
  `awk 'BEGIN { for (i = ${from}; i <= ${to}; i++) printf "%099d\\n", i }'`;

/** A command that waits for a file */
export const until = (name: string) => `until [ -e ${name} ]; do sleep 0.1; done`;

export const size = (file: string) => fs.statSync(file, { throwIfNoEntry: false })?.size;
export const read = (file: string) => fs.readFileSync(file, "latin1");

/** A rotation deletes the `.1` file before it renames the new one into place, so it can be missing */
export const readIfExists = (file: string) => {
  try {
    return read(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
};

/** Start a process with each name, wait until muxa checked the sizes, and quit */
export async function runProcesses(names: string[], options: Parameters<typeof runInTerminal>[1]) {
  const run = runInTerminal(
    names.flatMap((name) => ["-c", "true", name]),
    options,
  );
  await run.waitFor(new RegExp(`(DOWN(?! \\()[^]*){${names.length}}`));
  expect(await quit(run)).toBe(0);
  return run;
}
