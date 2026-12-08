import * as fs from "node:fs";
import * as path from "node:path";
import {
  cleanupFixture,
  createNpmWorkspace,
  createPackageJson,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { processesOf, runMuxaQuick } from "@tests/helpers/muxa-runner";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("Muxa CLI Integration > Error Cases", () => {
  it("should error when mixing basic and advanced modes", async () => {
    const result = await runMuxaQuick(["echo hello", "-c", "echo world"]);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("Cannot mix basic and advanced arguments");
  });

  it("should error when -c flag has no command", async () => {
    const result = await runMuxaQuick(["-c"]);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("Option -c requires a command");
  });

  it("should error when -w flag has no package", async () => {
    const result = await runMuxaQuick(["-w"]);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("Option -w requires a package identifier");
  });

  it("should error when -s flag has no package", async () => {
    const result = await runMuxaQuick(["-s"]);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("Option -s requires a package identifier");
  });

  it("should error when -s flag has no script", async () => {
    const result = await runMuxaQuick(["-s", "backend"]);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("Option -s requires a script name");
  });
});

describe("Muxa CLI Integration > Simple Commands", () => {
  it("should run basic commands", async () => {
    const result = await runMuxaQuick(["echo hello", "echo world"]);
    expect(result.code).toBe(0);
    expect(processesOf(result.stdout).map(({ command }) => command)).toEqual([
      "echo hello",
      "echo world",
    ]);
  });

  it("should run -c commands", async () => {
    const result = await runMuxaQuick(["-c", "echo hello", "-c", "echo world"]);
    expect(result.code).toBe(0);
    expect(processesOf(result.stdout).map(({ command }) => command)).toEqual([
      "echo hello",
      "echo world",
    ]);
  });

  it("should run -c commands with names", async () => {
    const result = await runMuxaQuick(["-c", "echo hello", "first", "-c", "echo world", "second"]);
    expect(result.code).toBe(0);
    expect(processesOf(result.stdout).map(({ name }) => name)).toEqual(["first", "second"]);
  });
});

describe("Muxa CLI Integration > Workspace Errors", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempWorkspace("muxa-test");
  });

  afterEach(() => {
    cleanupFixture(tempDir);
  });

  it("should error when using -w without workspace configuration", async () => {
    createPackageJson(tempDir, ".", "non-monorepo");

    const result = await runMuxaQuick(["-w", "backend", "npm run dev"], tempDir);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("No workspace configuration found");
  });

  it("should error when using -s without workspace configuration", async () => {
    createPackageJson(tempDir, ".", "non-monorepo");

    const result = await runMuxaQuick(["-s", "backend", "dev"], tempDir);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("No workspace configuration found");
  });

  it("should work with -c without workspace configuration", async () => {
    const result = await runMuxaQuick(["-c", "echo hello"], tempDir);
    expect(result.code).toBe(0);
    expect(processesOf(result.stdout)).toMatchObject([{ command: "echo hello" }]);
  });

  it("should error when package not found", async () => {
    createNpmWorkspace(tempDir, ["packages/*"]);
    fs.mkdirSync(path.join(tempDir, "packages"));

    const result = await runMuxaQuick(["-w", "nonexistent", "npm run dev"], tempDir);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("Package 'nonexistent' not found");
  });

  it("should error on ambiguous package identifier", async () => {
    createNpmWorkspace(tempDir, ["packages/*", "apps/*"]);
    createPackageJson(tempDir, "packages/backend", "@test/backend");
    createPackageJson(tempDir, "apps/backend", "@apps/backend");

    const result = await runMuxaQuick(["-w", "backend", "npm run dev"], tempDir);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("Ambiguous package identifier 'backend'");
  });
});
