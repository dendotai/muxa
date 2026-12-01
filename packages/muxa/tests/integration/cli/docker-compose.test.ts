import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { muxaRuntime } from "@tests/helpers/constants";
import { withFakeDocker } from "@tests/helpers/fake-docker";
import { cleanupFixture, createRootPackageWorkspace } from "@tests/helpers/fixture-helpers";
import { dekitTasksOf, processesOf, runMuxa } from "@tests/helpers/muxa-runner";

const COMPOSE_CONFIG = {
  services: {
    backend: { depends_on: { db: { condition: "service_healthy", required: true } } },
    db: { depends_on: null },
    redis: {},
  },
};

const up = (service: string) =>
  `docker compose --ansi never up --menu=false --no-log-prefix --exit-code-from ${service} ${service}`;

describe("muxa -d, Docker Compose services", () => {
  let dir: string;

  beforeEach(() => {
    // muxa runs in the real path: on macOS the temporary folder is a link
    dir = fs.realpathSync(createRootPackageWorkspace());
  });

  afterEach(() => {
    cleanupFixture(dir);
  });

  it("runs each Compose service as a process named after it, beside other processes", async () => {
    const result = await withFakeDocker(COMPOSE_CONFIG, (PATH) =>
      runMuxa(["-d", "redis", "-c", "echo web", "web"], { cwd: dir, env: { PATH } }),
    );

    expect(result.stderr).toBe("");
    expect(processesOf(result.stdout)).toEqual([
      {
        name: "redis",
        command: up("redis"),
        folder: dir,
        log: path.join(dir, ".muxa/logs/redis.log"),
      },
      { name: "web", command: "echo web", folder: dir, log: path.join(dir, ".muxa/logs/web.log") },
    ]);
  });

  it("adds a dependency the command does not name, which starts first, with ` *` on its tab", async () => {
    const result = await withFakeDocker(COMPOSE_CONFIG, (PATH) =>
      runMuxa(["-d", "backend"], { cwd: dir, env: { PATH } }),
    );

    expect(dekitTasksOf(result.stdout)).toEqual([
      expect.objectContaining({ label: "backend", cmd: up("backend"), deps: ["db"] }),
      expect.objectContaining({
        label: "db *",
        cmd: up("db"),
        ready: { log: "Attaching to db-1" },
        tags: ["added-dependency"],
        log: { file: path.join(dir, ".muxa/logs/db.log"), mode: "append" },
      }),
    ]);
  });

  it("names a service after the name given, and its dependents still wait for it", async () => {
    const result = await withFakeDocker(COMPOSE_CONFIG, (PATH) =>
      runMuxa(["-d", "db", "database", "-d", "backend", "api"], { cwd: dir, env: { PATH } }),
    );

    expect(dekitTasksOf(result.stdout)).toEqual([
      expect.objectContaining({
        label: "database",
        cmd: up("db"),
        ready: { log: "Attaching to db-1" },
        log: { file: path.join(dir, ".muxa/logs/database.log"), mode: "append" },
      }),
      expect.objectContaining({ label: "api", cmd: up("backend"), deps: ["database"] }),
    ]);
  });

  it("stops with the services of the Compose file when it has no such service", async () => {
    const result = await withFakeDocker(COMPOSE_CONFIG, (PATH) =>
      runMuxa(["-d", "postgres"], { cwd: dir, env: { PATH } }),
    );

    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      "No service 'postgres' in the Docker Compose file. Its services: backend, db, redis",
    );
  });

  it("stops with Compose's own error when it cannot read the Compose file", async () => {
    const result = await withFakeDocker("no configuration file provided: not found\n", (PATH) =>
      runMuxa(["-d", "db"], { cwd: dir, env: { PATH } }),
    );

    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      `muxa cannot read the Docker Compose file in ${dir}: no configuration file provided: not found`,
    );
  });

  it("stops when docker is not in PATH", async () => {
    const runtimePath = Bun.which(muxaRuntime);
    if (!runtimePath) throw new Error(`${muxaRuntime} not found`);

    const result = await runMuxa(["-d", "db"], {
      cwd: dir,
      env: { PATH: path.dirname(runtimePath) },
    });

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("muxa -d runs Docker Compose, and docker is not in PATH");
  });
});
