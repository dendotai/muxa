import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import homeOfTheRun from "./home-of-the-run.mjs";
import oneTemporaryDirectory from "./one-temporary-directory.mjs";

afterEach(() => vi.unstubAllEnvs());

test("a program that a test starts has the run's home, not the developer's", () => {
  const child =
    "const { HOME, XDG_DATA_HOME, DEKIT_DATA_DIR } = process.env; console.log(JSON.stringify([require('node:os').homedir(), HOME, XDG_DATA_HOME, DEKIT_DATA_DIR]))";
  const seen = JSON.parse(execFileSync(process.execPath, ["-e", child], { encoding: "utf8" }));
  expect(seen).toEqual([homedir(), homedir(), null, null]);
  expect(homedir()).toBe(join(tmpdir(), "home"));
  // The system's own record of the home, which no variable changes
  expect(realpathSync(homedir())).not.toBe(realpathSync(userInfo().homedir));
});

test("a run takes the variables of the developer's directories away, and gives them back", () => {
  vi.stubEnv("HOME", "/home/ada");
  vi.stubEnv("XDG_DATA_HOME", "/home/ada/data");
  vi.stubEnv("XDG_CONFIG_HOME", undefined);
  const { PATH } = process.env;
  const deleteDirectory = oneTemporaryDirectory();
  const giveBack = homeOfTheRun();
  const home = homedir();
  expect(home).toBe(join(tmpdir(), "home"));
  expect(existsSync(home)).toBe(true);
  expect(process.env.XDG_DATA_HOME).toBeUndefined();
  // Also where the `bun` in the developer's PATH is a script that needs the developer's home
  expect(execFileSync("bun", ["--version"], { encoding: "utf8" })).toMatch(/^\d+\./);

  giveBack();
  deleteDirectory();
  expect(process.env.HOME).toBe("/home/ada");
  expect(process.env.PATH).toBe(PATH);
  expect(process.env.XDG_DATA_HOME).toBe("/home/ada/data");
  expect(process.env.XDG_CONFIG_HOME).toBeUndefined();
  expect(existsSync(home)).toBe(false);
});
