import * as fs from "node:fs";
import * as path from "node:path";
import { createTempDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ComposeFileService,
  composeCommand,
  composeProcesses,
  readComposeServices,
} from "@/compose";

afterEach(() => {
  vi.unstubAllEnvs();
  deleteCreatedDirs();
});

const needs = (...services: string[]): ComposeFileService => ({
  depends_on: Object.fromEntries(
    services.map((service) => [service, { condition: "service_started", required: true }]),
  ),
});

describe("composeCommand", () => {
  it("starts and attaches the one service, with a plain log and the container's exit code", () => {
    expect(composeCommand("db")).toBe(
      "docker compose --ansi never up --menu=false --no-log-prefix --no-deps --exit-code-from db db",
    );
  });
});

describe("composeProcesses", () => {
  it("runs each named service, with no dependency", () => {
    expect(composeProcesses(["redis", "db"], { db: {}, redis: { depends_on: null } })).toEqual([
      {
        service: "redis",
        added: false,
        deps: [],
        ready: { log: "Attaching to redis-1" },
        job: false,
      },
      { service: "db", added: false, deps: [], ready: { log: "Attaching to db-1" }, job: false },
    ]);
  });

  it("adds a dependency that the command does not name, after the named services", () => {
    expect(composeProcesses(["backend"], { backend: needs("db"), db: {} })).toEqual([
      {
        service: "backend",
        added: false,
        deps: ["db"],
        ready: { log: "Attaching to backend-1" },
        job: false,
      },
      { service: "db", added: true, deps: [], ready: { log: "Attaching to db-1" }, job: false },
    ]);
  });

  it("adds a dependency once, for every service that needs it", () => {
    const processes = composeProcesses(["api", "worker"], {
      api: needs("db"),
      worker: needs("db"),
      db: {},
    });
    expect(processes.map(({ service, added }) => [service, added])).toEqual([
      ["api", false],
      ["worker", false],
      ["db", true],
    ]);
  });

  it("adds the dependencies of a dependency", () => {
    const processes = composeProcesses(["backend"], {
      backend: needs("cache"),
      cache: needs("db"),
      db: {},
    });
    expect(processes).toEqual([
      {
        service: "backend",
        added: false,
        deps: ["cache"],
        ready: { log: "Attaching to backend-1" },
        job: false,
      },
      {
        service: "cache",
        added: true,
        deps: ["db"],
        ready: { log: "Attaching to cache-1" },
        job: false,
      },
      { service: "db", added: true, deps: [], ready: { log: "Attaching to db-1" }, job: false },
    ]);
  });

  it("waits for a named service that another named service needs, and adds nothing", () => {
    expect(composeProcesses(["db", "backend"], { backend: needs("db"), db: {} })).toEqual([
      { service: "db", added: false, deps: [], ready: { log: "Attaching to db-1" }, job: false },
      {
        service: "backend",
        added: false,
        deps: ["db"],
        ready: { log: "Attaching to backend-1" },
        job: false,
      },
    ]);
  });

  it("waits for the container name that the Compose file sets", () => {
    const [, db] = composeProcesses(["backend"], {
      backend: needs("db"),
      db: { container_name: "mydb" },
    });
    expect(db?.ready).toEqual({ log: "Attaching to mydb" });
  });

  it("is ready once healthy when the Compose file gives it a healthcheck it does not turn off", () => {
    const [, db, cache] = composeProcesses(["backend"], {
      backend: needs("db", "cache"),
      db: { healthcheck: {} },
      cache: { healthcheck: { disable: true } },
    });
    expect(db?.ready).toEqual({
      cmd: ["sh", "-c", `[ "$(docker compose ps --format '{{.Health}}' db)" = healthy ]`],
    });
    expect(cache?.ready).toEqual({ log: "Attaching to cache-1" });
  });

  it("runs a dependency that must complete as a job, which its dependents wait to end", () => {
    const [, migrate] = composeProcesses(["backend"], {
      backend: {
        depends_on: {
          migrate: { condition: "service_completed_successfully", required: true },
        },
      },
      migrate: {},
    });
    expect(migrate).toEqual({ service: "migrate", added: true, deps: [], job: true });
  });

  it("names the services of the Compose file for a service it does not have", () => {
    expect(() => composeProcesses(["postgres"], { db: {}, redis: {} })).toThrow(
      "No service 'postgres' in the Docker Compose file. Its services: db, redis",
    );
  });
});

describe("readComposeServices", () => {
  /** A PATH with `script` as its `docker` alone */
  const withDocker = (script: string, mode = 0o755) => {
    const bin = createTempDir("muxa-fake-docker");
    fs.writeFileSync(path.join(bin, "docker"), `#!/bin/sh\n${script}\n`, { mode });
    vi.stubEnv("PATH", bin);
  };

  it("gives no services for a Compose file with none", () => {
    withDocker("echo '{}'");
    expect(readComposeServices("/")).toEqual({});
  });

  it("names the reason when docker does not start", () => {
    withDocker("", 0o644);
    expect(() => readComposeServices("/")).toThrow(/^muxa cannot start docker: .*EACCES/);
  });

  it("takes the reason from stdout when docker fails with nothing on stderr", () => {
    withDocker("echo 'unknown command: compose'; exit 1");
    expect(() => readComposeServices("/")).toThrow(
      "muxa cannot read the Docker Compose file in /: unknown command: compose",
    );
  });
});
