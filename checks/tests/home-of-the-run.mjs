import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

// Every program a test starts can name its files after these; one that is not set falls back to a directory in HOME.
const NOT_SET = [
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_STATE_HOME",
  "XDG_CACHE_HOME",
  "XDG_RUNTIME_DIR",
  "DEKIT_DATA_DIR",
];

/** Vitest's `globalSetup`, after one-temporary-directory.mjs: the tests and the programs they start get an empty home directory in the run's directory, so none writes to the developer's home. */
export default function setup() {
  const before = { ...process.env };
  // A version manager such as mise puts scripts in PATH that find the program through HOME, so the programs themselves come first.
  const bun = execFileSync("bun", ["-e", "console.log(process.execPath)"], { encoding: "utf8" });
  process.env.PATH = [dirname(bun.trim()), dirname(process.execPath), before.PATH].join(delimiter);
  const home = join(tmpdir(), "home");
  mkdirSync(home);
  process.env.HOME = home;
  for (const name of NOT_SET) delete process.env[name];
  return () => {
    for (const name of ["HOME", "PATH", ...NOT_SET]) {
      if (before[name] !== undefined) process.env[name] = before[name];
    }
  };
}
