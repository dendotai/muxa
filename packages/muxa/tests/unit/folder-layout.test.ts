import * as fs from "node:fs";
import * as path from "node:path";
import {
  createPackageJson,
  createTempFolder,
  deleteCreatedFolders,
  writeDenoConfig,
} from "@tests/helpers/fixture-helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { folderLayout, logDirsInTotal, runnersFolderOf } from "@/folder-layout";

describe("folderLayout", () => {
  let stateHome: string;

  beforeEach(() => {
    stateHome = createTempFolder("muxa-state");
    vi.stubEnv("XDG_STATE_HOME", stateHome);
  });

  afterEach(() => {
    deleteCreatedFolders();
    vi.unstubAllEnvs();
  });

  it("keeps a project's Log folder and runners in .muxa", () => {
    const project = createTempFolder("muxa-project");
    createPackageJson(project, ".", "app");

    expect(folderLayout(project)).toEqual({
      cwd: project,
      project: true,
      logDir: path.join(project, ".muxa", "logs"),
      shortLogDir: ".muxa/logs",
      runnersFolder: path.join(project, ".muxa"),
    });
  });

  it("takes a folder with deno.json for a project", () => {
    const project = createTempFolder("muxa-deno");
    writeDenoConfig(project, ".", { tasks: {} });

    expect(folderLayout(project).project).toBe(true);
  });

  it("keeps a plain folder's Log folder and runners in the state folder", () => {
    const logDir = path.join(stateHome, "muxa", "logs", "tmp_x_my__app");

    expect(folderLayout("/tmp/x/my_app")).toEqual({
      cwd: "/tmp/x/my_app",
      project: false,
      logDir,
      shortLogDir: logDir,
      runnersFolder: path.join(stateHome, "muxa", "runners", "tmp_x_my__app"),
    });
  });

  it("finds the runners folder of a recorded Log folder", () => {
    const project = createTempFolder("muxa-project");
    createPackageJson(project, ".", "app");
    const plain = createTempFolder("muxa-plain");

    for (const layout of [folderLayout(project), folderLayout(plain)]) {
      expect(runnersFolderOf(layout.logDir)).toBe(layout.runnersFolder);
    }
  });

  it("finds the runners folder of a Log folder recorded under another XDG_STATE_HOME", () => {
    const plain = createTempFolder("muxa-plain");
    const recorded = folderLayout(plain);
    vi.stubEnv("XDG_STATE_HOME", createTempFolder("muxa-other-state"));

    expect(runnersFolderOf(recorded.logDir)).toBe(recorded.runnersFolder);
  });

  it("shares maxSizeTotal among every home Log folder, and a project's with none", () => {
    const project = createTempFolder("muxa-project");
    createPackageJson(project, ".", "app");
    const first = folderLayout(createTempFolder("muxa-first")).logDir;
    const second = folderLayout(createTempFolder("muxa-second")).logDir;
    fs.mkdirSync(first, { recursive: true });
    fs.mkdirSync(second, { recursive: true });
    fs.writeFileSync(path.join(path.dirname(first), "stray.log"), "");

    expect(logDirsInTotal(folderLayout(project).logDir)).toEqual([
      path.join(project, ".muxa", "logs"),
    ]);
    expect(logDirsInTotal(first).sort()).toEqual([first, second].sort());
  });
});
