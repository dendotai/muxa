import * as fs from "node:fs";
import * as path from "node:path";
import { muxaRuntime } from "@tests/helpers/constants";
import { withFakePackageManager } from "@tests/helpers/fake-package-manager";
import {
  cleanupFixture,
  createMonorepoFixture,
  createTempWorkspace,
  writeDenoConfig,
} from "@tests/helpers/fixture-helpers";
import { dekitConfigOf, processesOf, runMuxa } from "@tests/helpers/muxa-runner";
import { afterEach, describe, expect, it } from "vitest";

describe("CLI > Deno workspace", () => {
  let fixtureDir: string;

  afterEach(() => cleanupFixture(fixtureDir));

  // muxa reports real paths, and macOS's temporary folder is a link into /private
  const createDenoFixture = () =>
    fs.realpathSync(
      createMonorepoFixture({
        type: "deno",
        packages: [
          { path: "packages/api", name: "@app/api", scripts: { dev: "deno run main.ts" } },
        ],
      }),
    );

  it("runs a member's task with deno task in the member folder, under .muxa/", async () => {
    fixtureDir = createDenoFixture();

    const result = await withFakePackageManager("deno", (PATH) =>
      runMuxa(["-s", "api", "dev"], { cwd: fixtureDir, env: { PATH } }),
    );

    expect(result.code).toBe(0);
    expect(processesOf(result.stdout)).toMatchObject([
      {
        name: "api:dev",
        command: "deno task dev",
        folder: path.join(fixtureDir, "packages/api"),
        log: expect.stringContaining(path.join(fixtureDir, ".muxa", "logs")),
      },
    ]);
    expect(dekitConfigOf(result.stdout)?.root).toContain(path.join(fixtureDir, ".muxa"));
  });

  it("runs a root deno.json task from the root with -s .", async () => {
    fixtureDir = createDenoFixture();
    writeDenoConfig(fixtureDir, ".", {
      workspace: ["./packages/api"],
      tasks: { check: "deno check" },
    });

    const result = await withFakePackageManager("deno", (PATH) =>
      runMuxa(["-s", ".", "check"], { cwd: fixtureDir, env: { PATH } }),
    );

    expect(result.code).toBe(0);
    expect(processesOf(result.stdout)).toMatchObject([
      { name: ".:check", command: "deno task check", folder: fixtureDir },
    ]);
  });

  it("runs a task of a Deno project with no workspace, no deno.lock, and no package.json", async () => {
    fixtureDir = fs.realpathSync(createTempWorkspace());
    writeDenoConfig(fixtureDir, ".", { tasks: { dev: "deno run main.ts" } });

    const result = await withFakePackageManager("deno", (PATH) =>
      runMuxa(["-s", ".", "dev"], { cwd: fixtureDir, env: { PATH } }),
    );

    expect(result.code).toBe(0);
    expect(processesOf(result.stdout)).toMatchObject([
      { name: ".:dev", command: "deno task dev", folder: fixtureDir },
    ]);
  });

  it("exits 1 with the install link when deno is not in PATH", async () => {
    fixtureDir = createDenoFixture();

    const result = await runMuxa(["-s", "api", "dev"], {
      cwd: fixtureDir,
      env: { PATH: path.dirname(muxaRuntime) },
    });

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Deno is not installed");
    expect(result.stderr).toContain("https://docs.deno.com/runtime/getting_started/installation/");
    expect(processesOf(result.stdout)).toEqual([]);
  });

  it("exits 1 and names the file of a missing task", async () => {
    fixtureDir = createDenoFixture();

    const result = await withFakePackageManager("deno", (PATH) =>
      runMuxa(["-s", "api", "start"], { cwd: fixtureDir, env: { PATH } }),
    );

    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      `Task 'start' not found in @app/api (${path.join(fixtureDir, "packages/api/deno.json")}:3)`,
    );
  });

  it("lists the members with muxa workspaces", async () => {
    fixtureDir = createDenoFixture();

    const result = await withFakePackageManager("deno", (PATH) =>
      runMuxa(["workspaces"], { cwd: fixtureDir, env: { PATH } }),
    );

    expect(result.stdout).toContain("(using deno workspaces)");
    expect(result.stdout).toContain("@app/api");
  });
});
