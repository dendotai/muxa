import * as fs from "node:fs";
import * as path from "node:path";
import { discoverWithPath, withFakePackageManager } from "@tests/helpers/fake-package-manager";
import {
  cleanupFixture,
  createNpmWorkspace,
  createPackageJson,
  createPnpmWorkspace,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { scriptCommand } from "@tests/helpers/script-command";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { shellWords } from "@/shell";
import {
  discoverWorkspaces,
  formatWorkspaceList,
  getWorkspacePatternsFromPackageJson,
  NO_WORKSPACE_CONFIG_ERROR,
  packageCommands,
  resolvePackage,
  rootScripts,
  type ScriptOrPackageCommand,
  startWarning,
  uniquePackages,
  type WorkspaceConfig,
} from "@/workspace";

describe("Workspace", () => {
  describe("getWorkspacePatternsFromPackageJson", () => {
    it("should extract patterns from array format", () => {
      const packageJson = {
        workspaces: ["packages/*", "apps/*"],
      };

      const patterns = getWorkspacePatternsFromPackageJson(packageJson);
      expect(patterns).toEqual(["packages/*", "apps/*"]);
    });

    it("should extract patterns from object format", () => {
      const packageJson = {
        workspaces: {
          packages: ["packages/*", "apps/*"],
        },
      };

      const patterns = getWorkspacePatternsFromPackageJson(packageJson);
      expect(patterns).toEqual(["packages/*", "apps/*"]);
    });

    it("should return empty array when no workspaces field", () => {
      const packageJson = {};

      const patterns = getWorkspacePatternsFromPackageJson(packageJson);
      expect(patterns).toEqual([]);
    });

    it("should return empty array when workspaces is empty", () => {
      const packageJson = {
        workspaces: [],
      };

      const patterns = getWorkspacePatternsFromPackageJson(packageJson);
      expect(patterns).toEqual([]);
    });

    it("should handle object format with empty packages", () => {
      const packageJson = {
        workspaces: {
          packages: [],
        },
      };

      const patterns = getWorkspacePatternsFromPackageJson(packageJson);
      expect(patterns).toEqual([]);
    });

    it("should handle object format without packages field", () => {
      const packageJson = {
        workspaces: {},
      };

      const patterns = getWorkspacePatternsFromPackageJson(packageJson);
      expect(patterns).toEqual([]);
    });
  });

  describe("discoverWorkspaces with different package managers", () => {
    it("should detect workspaces with bun (via bun.lock)", () => {
      const originalCwd = process.cwd();
      process.chdir(path.join(import.meta.dirname, "..", "fixtures", "bun-workspace"));

      const config = discoverWorkspaces();

      expect(config.type).toBe("bun");
      expect(config.packages.has("@bun-test/core")).toBe(true);
      expect(config.packages.has("bun-workspace-root")).toBe(true);

      process.chdir(originalCwd);
    });

    it("should detect pnpm workspaces via pnpm-workspace.yaml", () => {
      const originalCwd = process.cwd();
      process.chdir(path.join(import.meta.dirname, "..", "fixtures", "pnpm-workspace"));

      const config = discoverWorkspaces();

      expect(config.type).toBe("pnpm");
      expect(config.packages.has("@pnpm-test/utils")).toBe(true);
      expect(config.packages.has("pnpm-workspace-root")).toBe(true);

      process.chdir(originalCwd);
    });

    it("should discover yarn workspaces", async () => {
      const originalCwd = process.cwd();
      const originalPath = process.env.PATH;
      process.chdir(path.join(import.meta.dirname, "..", "fixtures", "yarn-workspace"));

      try {
        // discoverWorkspaces runs `which yarn` with process.env, so the fake yarn goes there
        const config = await withFakePackageManager("yarn", (PATH) => {
          process.env.PATH = PATH;
          return discoverWorkspaces();
        });

        expect(config.type).toBe("yarn");
        expect(config.packages.has("@yarn-test/core")).toBe(true);
        expect(config.packages.has("@yarn-test/utils")).toBe(true);
      } finally {
        process.env.PATH = originalPath;
        process.chdir(originalCwd);
      }
    });

    it("should return null workspace type when no workspace config exists", () => {
      const originalCwd = process.cwd();
      process.chdir(path.join(import.meta.dirname, "..", "fixtures", "no-workspace"));

      const config = discoverWorkspaces();

      expect(config.type).toBe(null); // No workspace configuration
      expect(config.packages.has(".")).toBe(true); // But root package is still added
      expect(config.packages.has("no-workspace-project")).toBe(true);

      process.chdir(originalCwd);
    });
  });

  describe("discoverWorkspaces", () => {
    it("should discover npm workspaces", () => {
      const originalCwd = process.cwd();
      process.chdir(path.join(import.meta.dirname, "..", "fixtures", "basic-npm"));

      const config = discoverWorkspaces();
      expect(config.type).toBe("npm");
      expect(config.packages.size).toBeGreaterThan(0);

      // Should include root package
      expect(config.packages.has(".")).toBe(true);
      expect(config.packages.has("basic-npm-monorepo")).toBe(true);

      // Should include workspace packages
      expect(config.packages.has("@basic/frontend")).toBe(true);
      expect(config.packages.has("@basic/backend")).toBe(true);
      expect(config.packages.has("shared")).toBe(true);

      process.chdir(originalCwd);
    });

    it("should handle ambiguous directory names", () => {
      const originalCwd = process.cwd();
      process.chdir(path.join(import.meta.dirname, "..", "fixtures", "ambiguous-names"));

      const config = discoverWorkspaces();

      // All packages should be discoverable by full name
      expect(config.packages.has("@app/backend")).toBe(true);
      expect(config.packages.has("@tools/backend")).toBe(true);
      expect(config.packages.has("@services/backend")).toBe(true);

      // Ambiguous directory name should NOT be mapped
      expect(config.packages.has("backend")).toBe(false);

      process.chdir(originalCwd);
    });
  });

  describe("resolvePackage", () => {
    it("should resolve by package name", () => {
      const originalCwd = process.cwd();
      process.chdir(path.join(import.meta.dirname, "..", "fixtures", "basic-npm"));

      const config = discoverWorkspaces();
      const info = resolvePackage("@basic/frontend", config);

      expect(info.name).toBe("@basic/frontend");
      expect(info.path).toBe("packages/frontend");

      process.chdir(originalCwd);
    });

    it("should resolve by path", () => {
      const originalCwd = process.cwd();
      process.chdir(path.join(import.meta.dirname, "..", "fixtures", "basic-npm"));

      const config = discoverWorkspaces();
      const info = resolvePackage("packages/backend", config);

      expect(info.name).toBe("@basic/backend");
      expect(info.path).toBe("packages/backend");

      process.chdir(originalCwd);
    });

    it("should resolve by unique directory name", () => {
      const originalCwd = process.cwd();
      process.chdir(path.join(import.meta.dirname, "..", "fixtures", "basic-npm"));

      const config = discoverWorkspaces();
      const info = resolvePackage("shared", config);

      expect(info.name).toBe("@basic/shared");
      expect(info.path).toBe("packages/shared");

      process.chdir(originalCwd);
    });

    it("should resolve root package with .", () => {
      const originalCwd = process.cwd();
      process.chdir(path.join(import.meta.dirname, "..", "fixtures", "basic-npm"));

      const config = discoverWorkspaces();
      const info = resolvePackage(".", config);

      expect(info.name).toBe("basic-npm-monorepo");
      expect(info.path).toBe(".");

      process.chdir(originalCwd);
    });

    it("should throw on ambiguous directory name", () => {
      const originalCwd = process.cwd();
      process.chdir(path.join(import.meta.dirname, "..", "fixtures", "ambiguous-names"));

      const config = discoverWorkspaces();

      expect(() => resolvePackage("backend", config)).toThrow(
        "Ambiguous package identifier 'backend'",
      );

      process.chdir(originalCwd);
    });

    it("should throw on package not found", () => {
      const originalCwd = process.cwd();
      process.chdir(path.join(import.meta.dirname, "..", "fixtures", "basic-npm"));

      const config = discoverWorkspaces();

      expect(() => resolvePackage("nonexistent", config)).toThrow(
        "Package 'nonexistent' not found",
      );

      process.chdir(originalCwd);
    });
  });

  describe("formatWorkspaceList", () => {
    it("should format workspace list nicely", () => {
      const originalCwd = process.cwd();
      process.chdir(path.join(import.meta.dirname, "..", "fixtures", "basic-npm"));

      const config = discoverWorkspaces();
      const output = formatWorkspaceList(config);

      expect(output).toContain("Found 5 workspaces");
      expect(output).toContain("basic-npm-monorepo");
      expect(output).toContain("@basic/frontend");
      expect(output).toContain("packages/frontend");

      process.chdir(originalCwd);
    });

    it("should handle empty workspace list", () => {
      const config: WorkspaceConfig = {
        packages: new Map(),
        root: "/fake/path",
        type: null,
        namedManager: null,
        scriptManager: "npm",
        denoMissing: false,
      };

      const output = formatWorkspaceList(config);
      expect(output).toBe("No workspaces found in current directory");
    });
  });

  describe("Error handling with MUXA_DEBUG", () => {
    let tempDir: string;
    let originalCwd: string;
    let originalDebug: string | undefined;
    let errorMessages: string[] = [];
    let originalError: typeof console.error;

    beforeEach(() => {
      originalCwd = process.cwd();
      originalDebug = process.env.MUXA_DEBUG;
      originalError = console.error;
      errorMessages = [];
      console.error = (...args: unknown[]) => {
        errorMessages.push(args.join(" "));
      };
    });

    afterEach(() => {
      process.chdir(originalCwd);
      if (originalDebug !== undefined) {
        process.env.MUXA_DEBUG = originalDebug;
      } else {
        delete process.env.MUXA_DEBUG;
      }
      console.error = originalError;
      if (tempDir) {
        cleanupFixture(tempDir);
      }
    });

    it("should handle malformed root package.json with debug logging", () => {
      tempDir = createTempWorkspace("invalid-json-test");
      fs.writeFileSync(path.join(tempDir, "package.json"), "{ invalid json");
      process.env.MUXA_DEBUG = "1";
      process.chdir(tempDir);

      const config = discoverWorkspaces();

      expect(config.packages.size).toBe(0); // No packages found
      expect(errorMessages.some((msg) => msg.includes("Failed to read root package.json"))).toBe(
        true,
      );
    });

    it("should handle malformed workspace package.json files", () => {
      tempDir = createTempWorkspace("invalid-workspace-test");

      createPackageJson(tempDir, ".", "test-root", { workspaces: ["packages/*"] });
      createPackageJson(tempDir, "packages/valid", "valid-package");
      fs.mkdirSync(path.join(tempDir, "packages", "invalid"));
      fs.writeFileSync(
        path.join(tempDir, "packages", "invalid", "package.json"),
        "{ invalid json syntax",
      );

      process.env.MUXA_DEBUG = "1";
      process.chdir(tempDir);

      const config = discoverWorkspaces();

      // Should have root and valid package, but not invalid
      expect(config.packages.has("test-root")).toBe(true);
      expect(config.packages.has("valid-package")).toBe(true);
      expect(config.packages.has("invalid-package")).toBe(false);
      expect(errorMessages.some((msg) => msg.includes("Failed to read package.json at"))).toBe(
        true,
      );
    });

    it("should handle root wildcard pattern with invalid package.json", () => {
      tempDir = createTempWorkspace("wildcard-test");

      createPackageJson(tempDir, ".", "wildcard-root", { workspaces: ["*"] });
      createPackageJson(tempDir, "valid", "valid-pkg");
      fs.mkdirSync(path.join(tempDir, "broken"));
      fs.writeFileSync(path.join(tempDir, "broken", "package.json"), "not valid json");

      process.env.MUXA_DEBUG = "1";
      process.chdir(tempDir);

      const config = discoverWorkspaces();

      expect(config.packages.has("wildcard-root")).toBe(true);
      expect(config.packages.has("valid-pkg")).toBe(true);
      expect(errorMessages.some((msg) => msg.includes("Failed to read package.json at"))).toBe(
        true,
      );
    });

    it("should detect pnpm workspaces and handle errors", () => {
      tempDir = createTempWorkspace("pnpm-error-test");

      createPnpmWorkspace(tempDir, ["packages/*"]);
      createPackageJson(tempDir, "packages/good", "good-pkg");
      fs.mkdirSync(path.join(tempDir, "packages", "bad"));
      fs.writeFileSync(path.join(tempDir, "packages", "bad", "package.json"), "{ broken json");

      process.env.MUXA_DEBUG = "1";
      process.chdir(tempDir);

      const config = discoverWorkspaces();

      expect(config.type).toBe("pnpm");
      expect(config.packages.has("good-pkg")).toBe(true);
      expect(
        errorMessages.some(
          (msg) => msg.includes("Failed to read package.json") && msg.includes("workspace"),
        ),
      ).toBe(true);
    });

    it("should handle malformed package.json in direct path patterns for pnpm", () => {
      tempDir = createTempWorkspace("pnpm-direct-path-test");

      createPnpmWorkspace(tempDir, ["specific-package", "another-package"]);
      fs.mkdirSync(path.join(tempDir, "specific-package"));
      fs.writeFileSync(
        path.join(tempDir, "specific-package", "package.json"),
        "{ invalid json content",
      );
      createPackageJson(tempDir, "another-package", "valid-package");

      process.env.MUXA_DEBUG = "1";
      process.chdir(tempDir);

      const config = discoverWorkspaces();

      expect(config.type).toBe("pnpm");
      expect(config.packages.has("valid-package")).toBe(true);
      expect(errorMessages.some((msg) => msg.includes("Failed to read package.json at"))).toBe(
        true,
      );
    });
  });

  describe("Workspace patterns", () => {
    let tempDir: string;
    let originalCwd: string;
    let originalPath: string | undefined;

    beforeEach(() => {
      originalCwd = process.cwd();
      originalPath = process.env.PATH;
      tempDir = createTempWorkspace("patterns-test");
    });

    afterEach(() => {
      process.chdir(originalCwd);
      process.env.PATH = originalPath;
      cleanupFixture(tempDir);
    });

    /** The directories of the packages muxa finds, the root left out */
    const packagePaths = (): string[] => {
      process.chdir(tempDir);
      return uniquePackages(discoverWorkspaces())
        .map((info) => info.path)
        .filter((p) => p !== ".")
        .sort();
    };

    const writePnpmWorkspace = (yaml: string) =>
      fs.writeFileSync(path.join(tempDir, "pnpm-workspace.yaml"), yaml);

    it("finds packages at any depth under `**`, skipping node_modules", () => {
      createNpmWorkspace(tempDir, ["packages/**"]);
      createPackageJson(tempDir, "packages/a", "a");
      createPackageJson(tempDir, "packages/group/b", "b");
      createPackageJson(tempDir, "packages/a/node_modules/dep", "dep");

      expect(packagePaths()).toEqual(["packages/a", "packages/group/b"]);
    });

    it("finds packages that `packages/*/lib` names", () => {
      createNpmWorkspace(tempDir, ["packages/*/lib"]);
      createPackageJson(tempDir, "packages/a/lib", "a-lib");
      createPackageJson(tempDir, "packages/b", "b");

      expect(packagePaths()).toEqual(["packages/a/lib"]);
    });

    it("finds packages that `packages/{a,b}` names", () => {
      createNpmWorkspace(tempDir, ["packages/{a,b}"]);
      createPackageJson(tempDir, "packages/a", "a");
      createPackageJson(tempDir, "packages/b", "b");
      createPackageJson(tempDir, "packages/c", "c");

      expect(packagePaths()).toEqual(["packages/a", "packages/b"]);
    });

    it("leaves out a directory that a `!` pattern in package.json names", () => {
      createNpmWorkspace(tempDir, ["packages/*", "!packages/old"]);
      createPackageJson(tempDir, "packages/a", "a");
      createPackageJson(tempDir, "packages/old", "old");

      expect(packagePaths()).toEqual(["packages/a"]);
    });

    it("keeps a package inside a directory that a `!` pattern leaves out", () => {
      createNpmWorkspace(tempDir, ["packages/**", "!packages/old"]);
      createPackageJson(tempDir, "packages/a", "a");
      createPackageJson(tempDir, "packages/old", "old");
      createPackageJson(tempDir, "packages/old/sub", "sub");

      expect(packagePaths()).toEqual(["packages/a", "packages/old/sub"]);
    });

    it("leaves out a directory that a `!` pattern in pnpm-workspace.yaml names", () => {
      createPnpmWorkspace(tempDir, ["packages/*", "!packages/old"]);
      createPackageJson(tempDir, "packages/a", "a");
      createPackageJson(tempDir, "packages/old", "old");

      expect(packagePaths()).toEqual(["packages/a"]);
    });

    it("reads a pnpm-workspace.yaml pattern with a comment after it", () => {
      writePnpmWorkspace("packages:\n  - 'packages/*' # every package\n");
      createPackageJson(tempDir, "packages/a", "a");

      expect(packagePaths()).toEqual(["packages/a"]);
    });

    it("reads pnpm-workspace.yaml `packages` as a list in brackets", () => {
      writePnpmWorkspace("packages: [packages/a, tools/*]\n");
      createPackageJson(tempDir, "packages/a", "a");
      createPackageJson(tempDir, "tools/cli", "cli");

      expect(packagePaths()).toEqual(["packages/a", "tools/cli"]);
    });

    it("reads package.json workspaces when the lockfile is npm's and pnpm-workspace.yaml is left over", () => {
      createNpmWorkspace(tempDir, ["apps/*"]);
      fs.writeFileSync(path.join(tempDir, "package-lock.json"), "{}");
      createPnpmWorkspace(tempDir, ["packages/*"]);
      createPackageJson(tempDir, "apps/web", "web");
      createPackageJson(tempDir, "packages/a", "a");

      expect(packagePaths()).toEqual(["apps/web"]);
    });

    it("reads pnpm-workspace.yaml for a pnpm lockfile when pnpm is not installed", () => {
      createPnpmWorkspace(tempDir, ["packages/*"]);
      fs.writeFileSync(path.join(tempDir, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
      createPackageJson(tempDir, "packages/a", "a");
      process.env.PATH = path.join(tempDir, "empty-bin");
      fs.mkdirSync(process.env.PATH);

      expect(packagePaths()).toEqual(["packages/a"]);
    });
  });

  describe("scriptCommand", () => {
    let tempDir: string;

    beforeEach(() => {
      tempDir = createTempWorkspace();
    });

    afterEach(() => {
      cleanupFixture(tempDir);
    });

    it("runs the package named `utils` when another package's directory is `utils`", () => {
      createNpmWorkspace(tempDir, ["packages/*"]);
      createPackageJson(tempDir, "packages/a", "utils", { scripts: { dev: "a" } });
      createPackageJson(tempDir, "packages/utils", "@org/b", { scripts: { dev: "b" } });

      const { dir } = scriptCommand(discoverWorkspaces(tempDir), "utils", "dev");

      expect(dir).toBe(path.join(tempDir, "packages/a"));
    });

    it("runs the root package named `utils` when a package's directory is `utils`", () => {
      createPackageJson(tempDir, ".", "utils", {
        workspaces: ["packages/*"],
        scripts: { dev: "root" },
      });
      createPackageJson(tempDir, "packages/utils", "@org/b", { scripts: { dev: "b" } });

      const { dir } = scriptCommand(discoverWorkspaces(tempDir), "utils", "dev");

      expect(dir).toBe(tempDir);
    });

    it("keeps a script name with a space or a shell operator as one word", () => {
      const scripts = { "my script": "x", "a&b;c": "y" };
      createPackageJson(tempDir, ".", "app", { scripts });
      const workspace = discoverWorkspaces(tempDir);

      for (const script of Object.keys(scripts)) {
        const { command } = scriptCommand(workspace, ".", script);
        expect(shellWords(command)).toEqual(["npm", "run", script]);
      }
    });

    it("cites the line of the `scripts` key when `scripts` is also a value above it", () => {
      fs.writeFileSync(
        path.join(tempDir, "package.json"),
        '{\n  "name": "app",\n  "files": ["scripts"],\n  "scripts": { "dev": "x" }\n}\n',
      );

      expect(() => scriptCommand(discoverWorkspaces(tempDir), ".", "build")).toThrow(
        `(${path.join(tempDir, "package.json")}:4)`,
      );
    });

    it("finds the named manager when PATH holds only its directory", () => {
      createPackageJson(tempDir, ".", "app", { scripts: { dev: "x" } });
      fs.writeFileSync(path.join(tempDir, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
      const binDir = path.join(tempDir, "bin");
      fs.mkdirSync(binDir);
      fs.writeFileSync(path.join(binDir, "pnpm"), "#!/bin/sh\n", { mode: 0o755 });

      const workspace = discoverWithPath(tempDir, binDir);

      expect(workspace.scriptManager).toBe("pnpm");
      expect(workspace.fallbackWarning).toBeUndefined();
    });
  });
});

describe("Workspace: what a start and migrate ask", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = createTempWorkspace();
  });

  afterEach(() => {
    cleanupFixture(tempDir);
  });

  describe("packageCommands", () => {
    it("runs a -w command as typed, in the Package directory", () => {
      createNpmWorkspace(tempDir, ["packages/*"]);
      createPackageJson(tempDir, "packages/web", "@test/web");

      const [planned] = packageCommands(discoverWorkspaces(tempDir), [
        { type: "workspace", target: "web", command: "ls -la" },
      ]);

      expect(planned).toMatchObject({
        command: "ls -la",
        dir: path.join(tempDir, "packages/web"),
        info: { name: "@test/web", dirName: "web" },
      });
    });

    it("gives each command in the order of the requests", () => {
      createNpmWorkspace(tempDir, ["apps/*"]);
      createPackageJson(tempDir, "apps/api", "api", { scripts: { dev: "x" } });
      createPackageJson(tempDir, "apps/web", "web");

      const planned = packageCommands(discoverWorkspaces(tempDir), [
        { type: "workspace", target: "web", command: "pwd" },
        { type: "script", target: "api", script: "dev" },
      ]);

      expect(planned.map(({ command }) => command)).toEqual(["pwd", "npm run dev"]);
    });

    it("names the unknown Package of a -w command", () => {
      createNpmWorkspace(tempDir, ["packages/*"]);
      createPackageJson(tempDir, "packages/web", "web");

      expect(() =>
        packageCommands(discoverWorkspaces(tempDir), [
          { type: "workspace", target: "nope", command: "ls" },
        ]),
      ).toThrow("Package 'nope' not found in workspace");
    });

    it.each<[string, ScriptOrPackageCommand]>([
      ["a -w command", { type: "workspace", target: ".", command: "ls" }],
      ["a -s command of a Package", { type: "script", target: "api", script: "dev" }],
    ])("stops %s with no workspace config", (_, request) => {
      createPackageJson(tempDir, ".", "app", { scripts: { dev: "x" } });
      const workspace = discoverWorkspaces(tempDir);
      expect(workspace.type).toBeNull();

      expect(() => packageCommands(workspace, [request])).toThrow(NO_WORKSPACE_CONFIG_ERROR);
    });

    it("runs a root script with no workspace config", () => {
      createPackageJson(tempDir, ".", "app", { scripts: { dev: "x" } });

      expect(scriptCommand(discoverWorkspaces(tempDir), ".", "dev").dir).toBe(tempDir);
    });

    it("names the missing workspace config before the missing script of an earlier command", () => {
      createPackageJson(tempDir, ".", "app", { scripts: { dev: "x" } });

      expect(() =>
        packageCommands(discoverWorkspaces(tempDir), [
          { type: "script", target: ".", script: "nope" },
          { type: "workspace", target: "web", command: "ls" },
        ]),
      ).toThrow(NO_WORKSPACE_CONFIG_ERROR);
    });
  });

  describe("startWarning", () => {
    const fallsBack = { fallbackWarning: "yarn is not in PATH, so muxa runs scripts with npm." };

    it("warns a start that runs a script with npm in place of the named manager", () => {
      const workspace = { ...discoverWorkspaces(tempDir), ...fallsBack };

      expect(startWarning(workspace, [{ type: "command" }, { type: "script" }])).toBe(
        "yarn is not in PATH, so muxa runs scripts with npm.",
      );
    });

    it("says nothing to a start that runs no script", () => {
      const workspace = { ...discoverWorkspaces(tempDir), ...fallsBack };

      expect(startWarning(workspace, [{ type: "workspace" }, { type: "command" }])).toBeUndefined();
    });

    it("says nothing when the named manager runs the scripts", () => {
      expect(startWarning(discoverWorkspaces(tempDir), [{ type: "script" }])).toBeUndefined();
    });
  });

  describe("rootScripts", () => {
    it("gives the root scripts and the named manager, even when it is not in PATH", () => {
      createPackageJson(tempDir, ".", "app", { scripts: { dev: "a & b" } });
      fs.writeFileSync(path.join(tempDir, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");

      expect(rootScripts(discoverWithPath(tempDir, ""))).toEqual({
        scripts: { dev: "a & b" },
        manager: "pnpm",
      });
    });

    it("gives npm when no manager is named, and no scripts for a package.json with none", () => {
      createPackageJson(tempDir, ".", "app");

      expect(rootScripts(discoverWorkspaces(tempDir))).toEqual({ scripts: {}, manager: "npm" });
    });
  });
});
