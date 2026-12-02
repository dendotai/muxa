import * as fs from "node:fs";
import * as path from "node:path";
import {
  cleanupFixture,
  createNpmWorkspace,
  createPackageJson,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { getMuxaProcesses } from "@tests/helpers/muxa-runner";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("Command Generation > Mixed Commands", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempWorkspace("muxa-mixed");
  });

  afterEach(() => {
    cleanupFixture(tempDir);
  });

  it("should mix workspace, script, and regular commands", async () => {
    createNpmWorkspace(tempDir, ["packages/*"]);
    createPackageJson(tempDir, "packages/backend", "@test/backend", {
      scripts: { dev: "nodemon" },
    });
    createPackageJson(tempDir, "packages/frontend", "@test/frontend");

    const result = await getMuxaProcesses(
      [
        "-s",
        "backend",
        "dev",
        "api",
        "-w",
        "frontend",
        "npm start",
        "web",
        "-c",
        "docker-compose up",
        "db",
      ],
      tempDir,
    );

    const root = fs.realpathSync(tempDir);
    expect(result.processes).toEqual([
      {
        name: "api",
        command: "npm run dev",
        folder: path.join(root, "packages", "backend"),
        log: path.join(root, ".muxa", "logs", "api.log"),
      },
      {
        name: "web",
        command: "npm start",
        folder: path.join(root, "packages", "frontend"),
        log: path.join(root, ".muxa", "logs", "web.log"),
      },
      {
        name: "db",
        command: "docker-compose up",
        folder: root,
        log: path.join(root, ".muxa", "logs", "db.log"),
      },
    ]);
  });
});
