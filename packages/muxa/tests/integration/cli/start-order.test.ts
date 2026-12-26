import { once } from "node:events";
import * as fs from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import * as path from "node:path";
import { muxaPath, muxaRuntime } from "@tests/helpers/constants";
import { withFakeDocker } from "@tests/helpers/fake-docker";
import { cleanupFixture, createRootPackageWorkspace } from "@tests/helpers/fixture-helpers";
import { dekitTasksOf, runMuxa } from "@tests/helpers/muxa-runner";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const healthy = (service: string) => ({
  cmd: ["sh", "-c", `[ "$(docker compose ps --format '{{.Health}}' ${service})" = healthy ]`],
});

/** muxa's own program, which dekit runs for a `tcp:` check */
const tcpCheck = (target: string) => ({
  cmd: [muxaRuntime, path.resolve(muxaPath), "--tcp-ready-check", target],
});

describe("--dep and --ready, start order between processes", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.realpathSync(createRootPackageWorkspace());
  });

  afterEach(() => {
    cleanupFixture(dir);
  });

  it("answers a tcp: check with an exit code, 1 also for a check that names no server", async () => {
    const server = createServer().listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const { port } = server.address() as AddressInfo;
      expect((await runMuxa(["--tcp-ready-check", `${port}`])).code).toBe(0);
    } finally {
      server.close();
    }
    expect((await runMuxa(["--tcp-ready-check"])).code).toBe(1);
  });

  it("starts a process once each process it names in --dep is ready", async () => {
    const result = await runMuxa(
      [
        "-c",
        "sleep 60",
        "db",
        "--ready",
        "tcp:5432",
        "-c",
        "echo api",
        "api",
        "--dep",
        "db",
        "--ready",
        "http://localhost:3000/health",
        "-c",
        "echo web",
        "web",
        "--dep",
        "api",
        "--dep",
        "db",
      ],
      { cwd: dir },
    );

    expect(result.stderr).toBe("");
    expect(dekitTasksOf(result.stdout)).toEqual([
      expect.objectContaining({ label: "db", ready: tcpCheck("5432") }),
      expect.objectContaining({
        label: "api",
        deps: ["db"],
        ready: { http: "http://localhost:3000/health" },
      }),
      expect.objectContaining({ label: "web", deps: ["api", "db"] }),
    ]);
  });

  it("leaves out the ready check of a process with no --ready, which is ready once it starts", async () => {
    const result = await runMuxa(["-c", "echo db", "db", "-c", "echo api", "api", "--dep", "db"], {
      cwd: dir,
    });

    const [db, api] = dekitTasksOf(result.stdout) ?? [];
    expect(db?.ready).toBeUndefined();
    expect(api?.deps).toEqual(["db"]);
  });

  it("stops before anything starts when --dep names no process of the command", async () => {
    const result = await runMuxa(
      ["-c", "echo db", "db", "-c", "echo api", "api", "-c", "echo web", "web", "--dep", "apii"],
      { cwd: dir },
    );

    expect(result.stderr).toContain("No process 'apii' to depend on. Processes: db, api and web");
    expect(result.stdout).not.toContain("Would write");
    expect(result.code).toBe(1);
  });

  it("stops before anything starts when processes wait on each other", async () => {
    const twoOf = await runMuxa(
      ["-c", "echo api", "api", "--dep", "web", "-c", "echo web", "web", "--dep", "api"],
      { cwd: dir },
    );
    expect(twoOf.stderr).toContain("api and web wait on each other");
    expect(twoOf.stdout).not.toContain("Would write");

    const one = await runMuxa(["-c", "echo api", "api", "--dep", "api"], { cwd: dir });
    expect(one.stderr).toContain("api waits on itself");
  });

  describe("with Compose services", () => {
    const config = (db: object) => ({ services: { db, backend: { depends_on: { db: {} } } } });

    it("waits on a Compose service with no healthcheck until Docker attaches to it", async () => {
      const result = await withFakeDocker(config({}), (PATH) =>
        runMuxa(["-d", "db", "-c", "echo api", "api", "--dep", "db"], { cwd: dir, env: { PATH } }),
      );

      expect(dekitTasksOf(result.stdout)).toEqual([
        expect.objectContaining({ label: "db", ready: { log: "Attaching to db-1" } }),
        expect.objectContaining({ label: "api", deps: ["db"] }),
      ]);
    });

    it("waits on a Compose service with a healthcheck until Docker reports it healthy", async () => {
      const db = { healthcheck: { test: ["CMD", "pg_isready"] } };
      const result = await withFakeDocker(config(db), (PATH) =>
        runMuxa(["-d", "backend", "-c", "echo api", "api", "--dep", "db"], {
          cwd: dir,
          env: { PATH },
        }),
      );

      expect(dekitTasksOf(result.stdout)).toEqual([
        expect.objectContaining({ label: "backend", deps: ["db"] }),
        expect.objectContaining({ label: "api", deps: ["db"] }),
        expect.objectContaining({ label: "db *", ready: healthy("db") }),
      ]);
    });

    it("takes the check of --ready over the Compose file's", async () => {
      const db = { healthcheck: { test: ["CMD", "pg_isready"] } };
      const result = await withFakeDocker(config(db), (PATH) =>
        runMuxa(["-d", "db", "--ready", "tcp:5432", "-c", "echo api", "api", "--dep", "db"], {
          cwd: dir,
          env: { PATH },
        }),
      );

      const [dbTask] = dekitTasksOf(result.stdout) ?? [];
      expect(dbTask?.ready).toEqual(tcpCheck("5432"));
    });

    it("stops on --ready for a service that its dependents wait to end", async () => {
      const jobConfig = {
        services: {
          migrate: {},
          backend: { depends_on: { migrate: { condition: "service_completed_successfully" } } },
        },
      };
      const result = await withFakeDocker(jobConfig, (PATH) =>
        runMuxa(["-d", "migrate", "--ready", "tcp:5432", "-d", "backend"], {
          cwd: dir,
          env: { PATH },
        }),
      );

      expect(result.stderr).toContain(
        "migrate takes no --ready: the processes that wait on it start once it ends",
      );
      expect(result.stdout).not.toContain("Would write");
    });

    it("keeps no healthcheck that the Compose file turns off", async () => {
      const db = { healthcheck: { disable: true } };
      const result = await withFakeDocker(config(db), (PATH) =>
        runMuxa(["-d", "db", "-c", "echo api", "api", "--dep", "db"], { cwd: dir, env: { PATH } }),
      );

      const [dbTask] = dekitTasksOf(result.stdout) ?? [];
      expect(dbTask?.ready).toEqual({ log: "Attaching to db-1" });
    });
  });
});
