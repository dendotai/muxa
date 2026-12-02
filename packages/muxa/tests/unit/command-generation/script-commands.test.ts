import * as fs from "node:fs";
import * as path from "node:path";
import { withFakePackageManager } from "@tests/helpers/fake-package-manager";
import {
  cleanupFixture,
  createNpmWorkspace,
  createPackageJson,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { getMuxaCommand, getMuxaProcesses } from "@tests/helpers/muxa-runner";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("Command Generation > Script Commands (-s flag)", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempWorkspace("muxa-script-test");
  });

  afterEach(() => {
    cleanupFixture(tempDir);
  });

  function createBackendWorkspace(scripts: Record<string, string>): void {
    createNpmWorkspace(tempDir, ["packages/*"]);
    createPackageJson(tempDir, "packages/backend", "@test/backend", { scripts });
  }

  it("should run script from workspace package", async () => {
    createBackendWorkspace({ dev: "nodemon server.js", build: "tsc" });

    const result = await getMuxaProcesses(["-s", "backend", "dev"], tempDir);
    expect(result.processes).toMatchObject([
      {
        name: "backend:dev",
        command: "npm run dev",
        folder: path.join(fs.realpathSync(tempDir), "packages", "backend"),
      },
    ]);
  });

  it("should use custom name for scripts", async () => {
    createBackendWorkspace({ dev: "nodemon" });

    const result = await getMuxaProcesses(["-s", "backend", "dev", "api"], tempDir);
    expect(result.processes).toMatchObject([{ name: "api" }]);
  });

  it("should detect yarn and use yarn run", async () => {
    fs.writeFileSync(path.join(tempDir, "yarn.lock"), "");
    createBackendWorkspace({ dev: "nodemon" });

    const result = await withFakePackageManager("yarn", (PATH) =>
      getMuxaProcesses(["-s", "backend", "dev"], tempDir, { PATH }),
    );
    expect(result.processes).toMatchObject([{ command: "yarn run dev" }]);
  });

  it("should run script from root with .", async () => {
    createPackageJson(tempDir, ".", "test-root", { scripts: { build: "webpack", test: "jest" } });

    const result = await getMuxaProcesses(["-s", ".", "build"], tempDir);
    expect(result.error).toBeNull();
    // Should use .:build as the default name (ADR 0005)
    expect(result.processes).toMatchObject([
      { name: ".:build", command: "npm run build", folder: fs.realpathSync(tempDir) },
    ]);
  });

  it("should use custom name for root script", async () => {
    createPackageJson(tempDir, ".", "test-root", { scripts: { dev: "nodemon" } });

    const result = await getMuxaProcesses(["-s", ".", "dev", "myapp"], tempDir);
    expect(result.error).toBeNull();
    expect(result.processes).toMatchObject([{ name: "myapp", command: "npm run dev" }]);
  });

  it("should error on missing script", async () => {
    createBackendWorkspace({ build: "tsc" });

    const result = await getMuxaCommand(["-s", "backend", "dev"], tempDir);
    expect(result.error).toContain("Script 'dev' not found");
    expect(result.error).toContain("Available scripts: build");
  });
});
