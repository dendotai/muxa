import * as fs from "node:fs";
import * as path from "node:path";
import {
  createPackageJson,
  createTempDir,
  deleteCreatedDirs,
  writeDenoConfig,
} from "@tests/helpers/fixture-helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dirLayout,
  dropFromLogDirList,
  ensureMuxaDir,
  logDirsInTotal,
  readLogDirList,
  recordLogDir,
  runnersDirOf,
} from "@/dir-layout";
import { readSettings, resolveLogLimits } from "@/settings";

const MB = 1024 ** 2;

describe("dirLayout", () => {
  let home: string;
  let stateHome: string;

  beforeEach(() => {
    home = createTempDir("muxa-home");
    stateHome = createTempDir("muxa-state");
    vi.stubEnv("HOME", home);
    vi.stubEnv("XDG_CONFIG_HOME", "");
    vi.stubEnv("XDG_STATE_HOME", stateHome);
  });

  const project = () => {
    const dir = createTempDir("muxa-project");
    createPackageJson(dir, ".", "app", { muxa: { mouseScrollSpeed: 2 } });
    return dir;
  };

  const writeHomeSettings = (settings: object) => {
    fs.mkdirSync(path.join(home, ".config", "muxa"), { recursive: true });
    fs.writeFileSync(path.join(home, ".config", "muxa", "settings.json"), JSON.stringify(settings));
  };

  afterEach(() => {
    deleteCreatedDirs();
    vi.unstubAllEnvs();
  });

  it("keeps a project's Log directory and runners in .muxa", () => {
    const project = createTempDir("muxa-project");
    createPackageJson(project, ".", "app");

    expect(dirLayout(project)).toEqual({
      cwd: project,
      project: true,
      logDir: path.join(project, ".muxa", "logs"),
      shortLogDir: ".muxa/logs",
      runnersDir: path.join(project, ".muxa", "runners"),
    });
  });

  it("takes a directory with deno.json for a project", () => {
    const project = createTempDir("muxa-deno");
    writeDenoConfig(project, ".", { tasks: {} });

    expect(dirLayout(project).project).toBe(true);
  });

  it("keeps a plain directory's Log directory and runners in the state directory", () => {
    const logDir = path.join(stateHome, "muxa", "logs", "tmp_x_my_app-2ab62c0c");

    expect(dirLayout("/tmp/x/my_app")).toEqual({
      cwd: "/tmp/x/my_app",
      project: false,
      logDir,
      shortLogDir: logDir,
      runnersDir: path.join(stateHome, "muxa", "runners", "tmp_x_my_app-2ab62c0c"),
    });
  });

  it.each([
    ["a colon and a slash", "/tmp/a:b", "/tmp/a/b"],
    ["an underscore beside a slash", "/a/_b", "/a_/b"],
    ["one long tail", `/x/${"a".repeat(250)}`, `/y/${"a".repeat(250)}`],
  ])("gives two directories with %s their own home directories", (_, first, second) => {
    const [one, two] = [dirLayout(first), dirLayout(second)];

    expect(one.logDir).not.toBe(two.logDir);
    expect(one.runnersDir).not.toBe(two.runnersDir);
  });

  it("finds the runners directory of a recorded Log directory", () => {
    const project = createTempDir("muxa-project");
    createPackageJson(project, ".", "app");
    const plain = createTempDir("muxa-plain");

    for (const layout of [dirLayout(project), dirLayout(plain)]) {
      expect(runnersDirOf(layout.logDir)).toBe(layout.runnersDir);
    }
  });

  it("finds the runners directory of a Log directory recorded under another XDG_STATE_HOME", () => {
    const plain = createTempDir("muxa-plain");
    const recorded = dirLayout(plain);
    vi.stubEnv("XDG_STATE_HOME", createTempDir("muxa-other-state"));

    expect(runnersDirOf(recorded.logDir)).toBe(recorded.runnersDir);
  });

  it("shares maxSizeTotal among every home Log directory, and a project's with none", () => {
    const project = createTempDir("muxa-project");
    createPackageJson(project, ".", "app");
    const first = dirLayout(createTempDir("muxa-first")).logDir;
    const second = dirLayout(createTempDir("muxa-second")).logDir;
    fs.mkdirSync(first, { recursive: true });
    fs.mkdirSync(second, { recursive: true });
    fs.writeFileSync(path.join(path.dirname(first), "stray.log"), "");

    expect(logDirsInTotal(dirLayout(project).logDir)).toEqual([
      path.join(project, ".muxa", "logs"),
    ]);
    expect(logDirsInTotal(first).sort()).toEqual([first, second].sort());
  });

  it("reads a project's Settings from its package.json, and a plain directory's from the home directory", () => {
    writeHomeSettings({ mouseScrollSpeed: 7 });

    expect(readSettings(dirLayout(project()))).toEqual({ mouseScrollSpeed: 2 });
    expect(readSettings(dirLayout(createTempDir("muxa-plain")))).toEqual({ mouseScrollSpeed: 7 });
  });

  it("gives a project and a plain directory their own default log limits", () => {
    expect(resolveLogLimits(dirLayout(project()), {})).toEqual({
      maxSizePerProcess: 100 * MB,
      maxSizeTotal: 500 * MB,
    });
    expect(resolveLogLimits(dirLayout(createTempDir("muxa-plain")), {})).toEqual({
      maxSizePerProcess: 50 * MB,
      maxSizeTotal: 200 * MB,
    });
  });

  it("makes .muxa with its .gitignore for a project, and keeps a .gitignore that is there", () => {
    const dir = project();
    ensureMuxaDir(dirLayout(dir));
    expect(fs.readFileSync(path.join(dir, ".muxa", ".gitignore"), "utf8")).toBe("*\n");

    fs.writeFileSync(path.join(dir, ".muxa", ".gitignore"), "mine\n");
    ensureMuxaDir(dirLayout(dir));
    expect(fs.readFileSync(path.join(dir, ".muxa", ".gitignore"), "utf8")).toBe("mine\n");
  });

  it("makes no .muxa in a plain directory", () => {
    const plain = createTempDir("muxa-plain");
    ensureMuxaDir(dirLayout(plain));

    expect(fs.readdirSync(plain)).toEqual([]);
  });

  it("records each Log directory once in the log directory list, and drops the ones that are gone", () => {
    const first = dirLayout(project());
    const second = dirLayout(createTempDir("muxa-plain"));
    recordLogDir(first);
    recordLogDir(second);
    recordLogDir(first);

    expect(fs.readFileSync(path.join(stateHome, "muxa", "log-directories"), "utf8")).toBe(
      `${first.logDir}\n${second.logDir}\n`,
    );
    dropFromLogDirList([first.logDir]);
    expect(readLogDirList()).toEqual([second.logDir]);
  });
});
