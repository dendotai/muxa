import * as fs from "node:fs";
import * as path from "node:path";
import {
  cleanupFixture,
  createPackageJson,
  createTempWorkspace,
  writeDenoConfig,
} from "@tests/helpers/fixture-helpers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { folderLayout, logDirsInTotal, runnersFolderOf } from "@/folder-layout";

describe("folderLayout", () => {
  const temps: string[] = [];
  const savedStateHome = process.env.XDG_STATE_HOME;
  let stateHome: string;

  const temp = (prefix: string) => {
    const dir = createTempWorkspace(prefix);
    temps.push(dir);
    return dir;
  };

  beforeEach(() => {
    stateHome = temp("muxa-state");
    process.env.XDG_STATE_HOME = stateHome;
  });

  afterEach(() => {
    for (const dir of temps.splice(0)) cleanupFixture(dir);
    if (savedStateHome === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = savedStateHome;
  });

  it("keeps a project's Log folder and runners in .muxa", () => {
    const project = temp("muxa-project");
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
    const project = temp("muxa-deno");
    writeDenoConfig(project, ".", { tasks: {} });

    expect(folderLayout(project).project).toBe(true);
  });

  it("keeps a plain folder's Log folder and runners in the state folder", () => {
    const plain = temp("muxa_plain");
    const name = plain
      .replaceAll("_", "__")
      .replace(/[/\\:{}]/g, "_")
      .replace(/^_/, "");
    const logDir = path.join(stateHome, "muxa", "logs", name);

    expect(folderLayout(plain)).toEqual({
      cwd: plain,
      project: false,
      logDir,
      shortLogDir: logDir,
      runnersFolder: path.join(stateHome, "muxa", "runners", name),
    });
  });

  it("finds the runners folder of a recorded Log folder", () => {
    const project = temp("muxa-project");
    createPackageJson(project, ".", "app");
    const plain = temp("muxa-plain");

    for (const layout of [folderLayout(project), folderLayout(plain)]) {
      expect(runnersFolderOf(layout.logDir)).toBe(layout.runnersFolder);
    }
  });

  it("finds the runners folder of a Log folder recorded under another XDG_STATE_HOME", () => {
    const plain = temp("muxa-plain");
    const recorded = folderLayout(plain);
    process.env.XDG_STATE_HOME = temp("muxa-other-state");

    expect(runnersFolderOf(recorded.logDir)).toBe(recorded.runnersFolder);
  });

  it("shares maxSizeTotal among every home Log folder, and a project's with none", () => {
    const project = temp("muxa-project");
    createPackageJson(project, ".", "app");
    const first = folderLayout(temp("muxa-first")).logDir;
    const second = folderLayout(temp("muxa-second")).logDir;
    fs.mkdirSync(first, { recursive: true });
    fs.mkdirSync(second, { recursive: true });
    fs.writeFileSync(path.join(path.dirname(first), "stray.log"), "");

    expect(logDirsInTotal(folderLayout(project).logDir)).toEqual([
      path.join(project, ".muxa", "logs"),
    ]);
    expect(logDirsInTotal(first).sort()).toEqual([first, second].sort());
  });
});
