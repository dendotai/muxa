import * as fs from "node:fs";
import * as path from "node:path";
import {
  cleanupFixture,
  createNpmWorkspace,
  createPackageJson,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { startProcesses } from "@tests/helpers/start-config";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("Command Generation > Workspace Commands (-w flag)", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempWorkspace("muxa-cmd-test");
    createNpmWorkspace(tempDir, ["packages/*"]);
    createPackageJson(tempDir, "packages/backend", "@test/backend");
  });

  afterEach(() => {
    cleanupFixture(tempDir);
  });

  it("should transform workspace command with cd", async () => {
    const result = await startProcesses(["-w", "backend", "npm run dev"], tempDir);
    expect(result.processes).toMatchObject([
      {
        name: "backend",
        command: "npm run dev",
        dir: path.join(fs.realpathSync(tempDir), "packages", "backend"),
      },
    ]);
  });

  it("should handle multiple workspace commands", async () => {
    createPackageJson(tempDir, "packages/frontend", "@test/frontend");

    const result = await startProcesses(
      ["-w", "backend", "npm run dev", "-w", "frontend", "npm start"],
      tempDir,
    );

    const root = fs.realpathSync(tempDir);
    expect(result.processes).toMatchObject([
      { name: "backend", command: "npm run dev", dir: path.join(root, "packages", "backend") },
      { name: "frontend", command: "npm start", dir: path.join(root, "packages", "frontend") },
    ]);
  });

  it("should use custom names for workspaces", async () => {
    const result = await startProcesses(["-w", "backend", "npm run dev", "api"], tempDir);
    expect(result.processes).toMatchObject([
      {
        name: "api",
        command: "npm run dev",
        dir: path.join(fs.realpathSync(tempDir), "packages", "backend"),
      },
    ]);
  });

  it("should escape quotes in workspace commands", async () => {
    const result = await startProcesses(["-w", "backend", "echo 'hello world'"], tempDir);
    expect(result.processes).toMatchObject([{ name: "backend", command: "echo 'hello world'" }]);
  });
});
