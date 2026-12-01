import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { withFakePackageManager } from "@tests/helpers/fake-package-manager";
import { cleanupFixture, createTempWorkspace } from "@tests/helpers/fixture-helpers";
import { getMuxaCommand, getMuxaProcesses } from "@tests/helpers/muxa-runner";

describe("Command Generation > Script Commands (-s flag)", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempWorkspace("muxa-script-test");
  });

  afterEach(() => {
    cleanupFixture(tempDir);
  });

  it("should run script from workspace package", async () => {
    fs.writeFileSync(
      path.join(tempDir, "package.json"),
      JSON.stringify({ name: "test", workspaces: ["packages/*"] }, null, 2),
    );

    fs.mkdirSync(path.join(tempDir, "packages", "backend"), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, "packages", "backend", "package.json"),
      JSON.stringify(
        {
          name: "@test/backend",
          scripts: {
            dev: "nodemon server.js",
            build: "tsc",
          },
        },
        null,
        2,
      ),
    );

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
    fs.writeFileSync(
      path.join(tempDir, "package.json"),
      JSON.stringify({ name: "test", workspaces: ["packages/*"] }, null, 2),
    );

    fs.mkdirSync(path.join(tempDir, "packages", "backend"), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, "packages", "backend", "package.json"),
      JSON.stringify(
        {
          name: "@test/backend",
          scripts: { dev: "nodemon" },
        },
        null,
        2,
      ),
    );

    const result = await getMuxaProcesses(["-s", "backend", "dev", "api"], tempDir);
    expect(result.processes).toMatchObject([{ name: "api" }]);
  });

  it("should detect yarn and use yarn run", async () => {
    fs.writeFileSync(path.join(tempDir, "yarn.lock"), "");
    fs.writeFileSync(
      path.join(tempDir, "package.json"),
      JSON.stringify({ name: "test", workspaces: ["packages/*"] }, null, 2),
    );

    fs.mkdirSync(path.join(tempDir, "packages", "backend"), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, "packages", "backend", "package.json"),
      JSON.stringify({ name: "@test/backend", scripts: { dev: "nodemon" } }, null, 2),
    );

    const result = await withFakePackageManager("yarn", (PATH) =>
      getMuxaProcesses(["-s", "backend", "dev"], tempDir, { PATH }),
    );
    expect(result.processes).toMatchObject([{ command: "yarn run dev" }]);
  });

  it("should run script from root with .", async () => {
    fs.writeFileSync(
      path.join(tempDir, "package.json"),
      JSON.stringify(
        {
          name: "test-root",
          scripts: {
            build: "webpack",
            test: "jest",
          },
        },
        null,
        2,
      ),
    );

    const result = await getMuxaProcesses(["-s", ".", "build"], tempDir);
    expect(result.error).toBeNull();
    // Should use .:build as the default name (ADR 0005)
    expect(result.processes).toMatchObject([
      { name: ".:build", command: "npm run build", folder: fs.realpathSync(tempDir) },
    ]);
  });

  it("should use custom name for root script", async () => {
    fs.writeFileSync(
      path.join(tempDir, "package.json"),
      JSON.stringify(
        {
          name: "test-root",
          scripts: {
            dev: "nodemon",
          },
        },
        null,
        2,
      ),
    );

    const result = await getMuxaProcesses(["-s", ".", "dev", "myapp"], tempDir);
    expect(result.error).toBeNull();
    expect(result.processes).toMatchObject([{ name: "myapp", command: "npm run dev" }]);
  });

  it("should error on missing script", async () => {
    fs.writeFileSync(
      path.join(tempDir, "package.json"),
      JSON.stringify({ name: "test", workspaces: ["packages/*"] }, null, 2),
    );

    fs.mkdirSync(path.join(tempDir, "packages", "backend"), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, "packages", "backend", "package.json"),
      JSON.stringify(
        {
          name: "@test/backend",
          scripts: { build: "tsc" },
        },
        null,
        2,
      ),
    );

    const result = await getMuxaCommand(["-s", "backend", "dev"], tempDir);
    expect(result.error).toContain("Script 'dev' not found");
    expect(result.error).toContain("Available scripts: build");
  });
});
