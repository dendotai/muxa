import * as fs from "node:fs";
import * as path from "node:path";
import { fixturesPath } from "@tests/helpers/constants";
import { withFakeDocker } from "@tests/helpers/fake-docker";
import {
  cleanupFixture,
  createMonorepoFixture,
  createRootPackageWorkspace,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { detectPackageManager, type PackageManager } from "@/package-manager";
import { type ParseResult, parseArguments } from "@/parser";
import { planProcesses } from "@/processes";
import { discoverWorkspaces } from "@/workspace";

describe("planProcesses", () => {
  let tempDir: string | null = null;
  let originalCwd: string;

  beforeEach(() => {
    originalCwd = process.cwd();
  });

  afterEach(() => {
    process.chdir(originalCwd);
    if (tempDir) {
      cleanupFixture(tempDir);
      tempDir = null;
    }
  });

  describe("using real fixtures", () => {
    it("should work with npm workspace fixture", () => {
      process.chdir(path.join(fixturesPath, "basic-npm"));
      const workspace = discoverWorkspaces();
      const packageManager = detectPackageManager(process.cwd());

      const parsed: ParseResult = {
        mode: "advanced",
        commands: [{ type: "script", target: "@basic/backend", script: "dev" }],
      };

      const result = planProcesses(parsed, workspace, packageManager);

      expect(result).toHaveLength(1);
      expect(result[0]?.name).toBe("backend:dev");
      expect(result[0]?.needsShell).toBe(false);
      expect(result[0]?.command).toBe("npm run dev");
      expect(result[0]?.folder).toMatch(/\/packages\/backend$/);
    });

    it("should work with scoped packages", () => {
      process.chdir(path.join(fixturesPath, "scoped-packages"));
      const workspace = discoverWorkspaces();
      const packageManager = detectPackageManager(process.cwd());

      const parsed: ParseResult = {
        mode: "advanced",
        commands: [{ type: "script", target: "@company/auth", script: "build" }],
      };

      const result = planProcesses(parsed, workspace, packageManager);

      expect(result).toHaveLength(1);
      expect(result[0]?.name).toBe("auth:build");
      expect(result[0]?.folder).toMatch(/\/libs\/auth$/);
    });
  });

  describe("command type", () => {
    it("should transform simple commands", () => {
      tempDir = createMonorepoFixture({
        type: "npm",
        packages: [],
      });
      process.chdir(tempDir);
      const workspace = discoverWorkspaces();
      const packageManager = detectPackageManager(tempDir);

      const parsed: ParseResult = {
        mode: "advanced",
        commands: [{ type: "command", command: "echo hello", name: "test" }],
      };

      const result = planProcesses(parsed, workspace, packageManager);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        name: "test",
        typed: "test",
        tabName: "test",
        command: "echo hello",
        needsShell: false,
        taskPath: "test",
        logFile: "test.log",
        deps: [],
        added: false,
        job: false,
      });
    });

    it("should detect shell operators and set needsShell", () => {
      tempDir = createMonorepoFixture({
        type: "npm",
        packages: [],
      });
      process.chdir(tempDir);
      const workspace = discoverWorkspaces();
      const packageManager = detectPackageManager(tempDir);

      const shellCommands = [
        "echo hello && echo world",
        "echo hello || echo world",
        "echo hello | grep world",
        "echo hello; echo world",
        "echo hello > output.txt",
        "echo hello < input.txt",
        "ls *.txt",
        "echo $HOME",
      ];

      for (const cmd of shellCommands) {
        const parsed: ParseResult = {
          mode: "advanced",
          commands: [{ type: "command", command: cmd }],
        };

        const result = planProcesses(parsed, workspace, packageManager);
        expect(result[0]?.needsShell).toBe(true);
      }
    });
  });

  describe("script type", () => {
    it("should transform script commands", () => {
      tempDir = createMonorepoFixture({
        type: "npm",
        packages: [{ path: "packages/api", name: "@test/api", scripts: { dev: "node index.js" } }],
      });
      process.chdir(tempDir);
      const workspace = discoverWorkspaces();
      const packageManager = detectPackageManager(tempDir);

      const parsed: ParseResult = {
        mode: "advanced",
        commands: [{ type: "script", target: "api", script: "dev", name: "api:dev" }],
      };

      const result = planProcesses(parsed, workspace, packageManager);

      expect(result).toHaveLength(1);
      expect(result[0]?.name).toBe("api:dev");
      expect(result[0]?.needsShell).toBe(false);
      expect(result[0]?.command).toBe("npm run dev");
      expect(result[0]?.folder).toMatch(/\/packages\/api$/);
    });

    it("should handle root package scripts with '.'", () => {
      tempDir = createRootPackageWorkspace({ workspaces: [], scripts: { build: "echo building" } });

      process.chdir(tempDir);
      const workspace = discoverWorkspaces();
      const packageManager = detectPackageManager(tempDir);

      const parsed: ParseResult = {
        mode: "advanced",
        commands: [{ type: "script", target: ".", script: "build" }],
      };

      const result = planProcesses(parsed, workspace, packageManager);
      expect(result[0]?.name).toBe(".:build");
      expect(result[0]?.command).toBe("npm run build");
      expect(result[0]?.folder).toBe(workspace.root);
    });

    it("should throw error for invalid script", () => {
      tempDir = createMonorepoFixture({
        type: "npm",
        packages: [{ path: "packages/api", name: "@test/api", scripts: { dev: "node index.js" } }],
      });
      process.chdir(tempDir);
      const workspace = discoverWorkspaces();
      const packageManager = detectPackageManager(tempDir);

      const parsed: ParseResult = {
        mode: "advanced",
        commands: [{ type: "script", target: "api", script: "nonexistent" }],
      };

      expect(() => planProcesses(parsed, workspace, packageManager)).toThrow(
        "Script 'nonexistent' not found",
      );
    });
  });

  describe("workspace type", () => {
    it("should transform workspace commands", () => {
      tempDir = createMonorepoFixture({
        type: "yarn",
        packages: [{ path: "packages/web", name: "@test/web" }],
      });
      process.chdir(tempDir);
      const workspace = discoverWorkspaces();
      const packageManager = detectPackageManager(tempDir);

      const parsed: ParseResult = {
        mode: "advanced",
        commands: [{ type: "workspace", target: "web", command: "ls -la", name: "list" }],
      };

      const result = planProcesses(parsed, workspace, packageManager);

      expect(result).toHaveLength(1);
      expect(result[0]?.name).toBe("list");
      expect(result[0]?.needsShell).toBe(false);
      expect(result[0]?.command).toBe("ls -la");
      expect(result[0]?.folder).toMatch(/\/packages\/web$/);
    });

    it("should use directory name as default name", () => {
      tempDir = createMonorepoFixture({
        type: "pnpm",
        packages: [{ path: "apps/mobile", name: "mobile-app" }],
      });
      process.chdir(tempDir);
      const workspace = discoverWorkspaces();
      const packageManager = detectPackageManager(tempDir);

      const parsed: ParseResult = {
        mode: "advanced",
        commands: [{ type: "workspace", target: "mobile", command: "pwd" }],
      };

      const result = planProcesses(parsed, workspace, packageManager);
      expect(result[0]?.name).toBe("mobile");
    });
  });

  describe("workspace validation", () => {
    it("should throw error when workspace is required but not configured", () => {
      tempDir = createMonorepoFixture({
        type: "npm",
        packages: [],
      });
      // Remove workspace config to simulate non-workspace project
      fs.unlinkSync(path.join(tempDir, "package.json"));

      process.chdir(tempDir);
      const workspace = discoverWorkspaces();
      const packageManager = detectPackageManager(tempDir);

      const parsed: ParseResult = {
        mode: "advanced",
        commands: [{ type: "script", target: "api", script: "dev" }],
      };

      expect(() => planProcesses(parsed, workspace, packageManager)).toThrow(
        "No workspace configuration found",
      );
    });

    it.each<PackageManager>(["npm", "yarn", "pnpm", "bun"])(
      "should work with the %s package manager",
      (pm) => {
        tempDir = createMonorepoFixture({
          type: pm,
          packages: [
            { path: "packages/test", name: "@test/package", scripts: { start: "node ." } },
          ],
        });

        process.chdir(tempDir);
        const workspace = discoverWorkspaces();
        const packageManager = detectPackageManager(tempDir);

        const parsed: ParseResult = {
          mode: "advanced",
          commands: [{ type: "script", target: "test", script: "start" }],
        };

        const result = planProcesses(parsed, workspace, packageManager);
        expect(result[0]?.command).toContain(packageManager.runCommand);
        expect(result[0]?.command).toContain("start");
      },
    );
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
      process.chdir(tempDir);
      const workspace = discoverWorkspaces();
      const packageManager = detectPackageManager(tempDir);

      const parsed: ParseResult = {
        mode: "advanced",
        commands: [
          { type: "command", command: "echo start", name: "startup" },
          { type: "script", target: "api", script: "dev" },
          { type: "workspace", target: "web", command: "npm install" },
        ],
      };

      const result = planProcesses(parsed, workspace, packageManager);

      expect(result).toHaveLength(3);
      expect(result[0]?.name).toBe("startup");
      expect(result[1]?.name).toBe("api:dev");
      expect(result[2]?.name).toBe("web");
    });
  });

  describe("start order", () => {
    const plan = (args: string[], cwd = createTempWorkspace()) => {
      tempDir = cwd;
      process.chdir(cwd);
      const workspace = discoverWorkspaces();
      return planProcesses(parseArguments(args), workspace, detectPackageManager(cwd), cwd);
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
