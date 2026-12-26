import * as path from "node:path";
import { fixturesPath } from "@tests/helpers/constants";
import { withFakeDocker } from "@tests/helpers/fake-docker";
import {
  cleanupFixture,
  createMonorepoFixture,
  createRootPackageWorkspace,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { parseStart } from "@tests/helpers/parse-start";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ParsedCommand, StartCommand } from "@/parser";
import { planProcesses } from "@/processes";
import { discoverWorkspaces } from "@/workspace";

const startOf = (commands: ParsedCommand[]): StartCommand => ({
  kind: "start",
  commands,
  killOthers: false,
  dryRun: false,
});

describe("planProcesses", () => {
  let tempDir: string | null = null;
  afterEach(() => {
    if (tempDir) {
      cleanupFixture(tempDir);
      tempDir = null;
    }
  });

  describe("using real fixtures", () => {
    it("should work with npm workspace fixture", () => {
      const workspace = discoverWorkspaces(path.join(fixturesPath, "basic-npm"));

      const parsed = startOf([{ type: "script", target: "@basic/backend", script: "dev" }]);

      const result = planProcesses(parsed, workspace);

      expect(result).toHaveLength(1);
      expect(result[0]?.name).toBe("backend:dev");
    });

    it("should work with scoped packages", () => {
      const workspace = discoverWorkspaces(path.join(fixturesPath, "scoped-packages"));

      const parsed = startOf([{ type: "script", target: "@company/auth", script: "build" }]);

      const result = planProcesses(parsed, workspace);

      expect(result).toHaveLength(1);
      expect(result[0]?.name).toBe("auth:build");
    });
  });

  describe("command type", () => {
    it("should transform simple commands", () => {
      tempDir = createMonorepoFixture({
        type: "npm",
        packages: [],
      });
      const workspace = discoverWorkspaces(tempDir);

      const parsed = startOf([{ type: "command", command: "echo hello", name: "test" }]);

      const result = planProcesses(parsed, workspace);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        name: "test",
        typed: "test",
        tabName: "test",
        command: "echo hello",
        taskPath: "test",
        deps: [],
        added: false,
        job: false,
      });
    });
  });

  describe("script type", () => {
    it("should transform script commands", () => {
      tempDir = createMonorepoFixture({
        type: "npm",
        packages: [{ path: "packages/api", name: "@test/api", scripts: { dev: "node index.js" } }],
      });
      const workspace = discoverWorkspaces(tempDir);

      const parsed = startOf([{ type: "script", target: "api", script: "dev", name: "api:dev" }]);

      const result = planProcesses(parsed, workspace);

      expect(result).toHaveLength(1);
      expect(result[0]?.name).toBe("api:dev");
    });

    it("should handle root package scripts with '.'", () => {
      tempDir = createRootPackageWorkspace({ workspaces: [], scripts: { build: "echo building" } });

      const workspace = discoverWorkspaces(tempDir);

      const parsed = startOf([{ type: "script", target: ".", script: "build" }]);

      const result = planProcesses(parsed, workspace);
      expect(result[0]?.name).toBe(".:build");
    });
  });

  describe("workspace type", () => {
    it("should transform workspace commands", () => {
      tempDir = createMonorepoFixture({
        type: "yarn",
        packages: [{ path: "packages/web", name: "@test/web" }],
      });
      const workspace = discoverWorkspaces(tempDir);

      const parsed = startOf([
        { type: "workspace", target: "web", command: "ls -la", name: "list" },
      ]);

      const result = planProcesses(parsed, workspace);

      expect(result).toHaveLength(1);
      expect(result[0]?.name).toBe("list");
    });

    it("should use directory name as default name", () => {
      tempDir = createMonorepoFixture({
        type: "pnpm",
        packages: [{ path: "apps/mobile", name: "mobile-app" }],
      });
      const workspace = discoverWorkspaces(tempDir);

      const parsed = startOf([{ type: "workspace", target: "mobile", command: "pwd" }]);

      const result = planProcesses(parsed, workspace);
      expect(result[0]?.name).toBe("mobile");
    });
  });

  describe("multiple commands", () => {
    it("should transform multiple mixed commands", () => {
      tempDir = createMonorepoFixture({
        type: "npm",
        packages: [
          { path: "apps/api", name: "api", scripts: { dev: "nodemon" } },
          { path: "apps/web", name: "web" },
        ],
      });
      const workspace = discoverWorkspaces(tempDir);

      const parsed = startOf([
        { type: "command", command: "echo start", name: "startup" },
        { type: "script", target: "api", script: "dev" },
        { type: "workspace", target: "web", command: "npm install" },
      ]);

      const result = planProcesses(parsed, workspace);

      expect(result).toHaveLength(3);
      expect(result[0]?.name).toBe("startup");
      expect(result[1]?.name).toBe("api:dev");
      expect(result[2]?.name).toBe("web");
    });
  });

  describe("start order", () => {
    const plan = (args: string[], cwd = createTempWorkspace()) => {
      tempDir = cwd;
      const workspace = discoverWorkspaces(cwd);
      return planProcesses(parseStart(args), workspace, cwd);
    };

    it("gives a process the task path of each process its --dep names", () => {
      const [api, web] = plan([
        "-c",
        "echo api",
        "API Server",
        "-c",
        "echo web",
        "web",
        "--dep",
        "API Server",
      ]);
      expect(api?.deps).toEqual([]);
      expect(web?.deps).toEqual(["API_Server"]);
    });

    it("stops on a --dep that names no process", () => {
      expect(() => plan(["-c", "echo a", "a", "--dep", "b"])).toThrow(
        "No process 'b' to depend on. Processes: a",
      );
    });

    it("stops on a --dep that names a tab name two processes share", () => {
      expect(() =>
        plan(["-c", "echo a", "web", "-c", "echo b", "web", "-c", "echo c", "x", "--dep", "web"]),
      ).toThrow("More than one process 'web' to depend on: echo a and echo b");
    });

    it("tells the processes that share a --dep name by their package directory", () => {
      const root = path.join(fixturesPath, "basic-npm");
      const args = ["-s", "@basic/backend", "dev", "web", "-s", "@basic/frontend", "dev", "web"];
      expect(() =>
        planProcesses(
          parseStart([...args, "-c", "echo x", "x", "--dep", "web"]),
          discoverWorkspaces(root),
          root,
        ),
      ).toThrow(
        "More than one process 'web' to depend on: npm run dev in packages/backend and npm run dev in packages/frontend",
      );
    });

    it("names the root package's directory `.` among the processes that share a --dep name", () => {
      const root = createRootPackageWorkspace({ scripts: { dev: "vite" } });
      const args = ["-s", ".", "dev", "web", "-c", "echo b", "web", "-c", "echo c", "x"];
      expect(() => plan([...args, "--dep", "web"], root)).toThrow(
        "More than one process 'web' to depend on: npm run dev in . and echo b",
      );
    });

    it("stops on processes that wait on each other", () => {
      expect(() =>
        plan(["-c", "echo a", "a", "--dep", "b", "-c", "echo b", "b", "--dep", "a"]),
      ).toThrow("a and b wait on each other");
      expect(() => plan(["-c", "echo a", "a", "--dep", "a"])).toThrow("a waits on itself");
    });

    describe("with Compose services", () => {
      const services = {
        services: {
          migrate: {},
          db: {},
          api: { depends_on: { db: {}, migrate: { condition: "service_completed_successfully" } } },
        },
      };
      let originalPath: string | undefined;
      beforeEach(() => {
        originalPath = process.env.PATH;
      });
      afterEach(() => {
        process.env.PATH = originalPath;
      });
      const planWithDocker = (args: string[]) =>
        withFakeDocker(services, (PATH) => {
          process.env.PATH = PATH;
          return plan(args);
        });

      it("adds the services a named one needs, each waited on with its own check", async () => {
        const [api, db, migrate] = await planWithDocker(["-d", "api"]);
        expect(api).toMatchObject({ typed: "api", added: false, deps: ["db", "migrate"] });
        expect(api?.ready).toBeUndefined();
        expect(db).toMatchObject({
          typed: "db",
          added: true,
          job: false,
          ready: { log: "Attaching to db-1" },
        });
        expect(migrate).toMatchObject({ typed: "migrate", added: true, job: true });
        expect(migrate?.ready).toBeUndefined();
      });

      it("stops on --ready for a service its dependents wait to end", async () => {
        await expect(
          planWithDocker(["-d", "migrate", "--ready", "tcp:1", "-d", "api"]),
        ).rejects.toThrow(
          "migrate takes no --ready: the processes that wait on it start once it ends",
        );
      });
    });
  });
});
