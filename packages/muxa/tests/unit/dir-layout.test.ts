import * as fs from "node:fs";
import * as path from "node:path";
import {
  createPackageJson,
  createTempDir,
  deleteCreatedDirs,
  writeDenoConfig,
} from "@tests/helpers/fixture-helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dirLayout, logDirsInTotal, runnersDirOf } from "@/dir-layout";

describe("dirLayout", () => {
  let stateHome: string;

  beforeEach(() => {
    stateHome = createTempDir("muxa-state");
    vi.stubEnv("XDG_STATE_HOME", stateHome);
  });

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
      runnersDir: path.join(project, ".muxa"),
    });
  });

  it("takes a directory with deno.json for a project", () => {
    const project = createTempDir("muxa-deno");
    writeDenoConfig(project, ".", { tasks: {} });

    expect(dirLayout(project).project).toBe(true);
  });

  it("keeps a plain directory's Log directory and runners in the state directory", () => {
    const logDir = path.join(stateHome, "muxa", "logs", "tmp_x_my__app");

    expect(dirLayout("/tmp/x/my_app")).toEqual({
      cwd: "/tmp/x/my_app",
      project: false,
      logDir,
      shortLogDir: logDir,
      runnersDir: path.join(stateHome, "muxa", "runners", "tmp_x_my__app"),
    });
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
});
