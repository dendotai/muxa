import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { dekitBinaryPath } from "@/dekit";
import { dirLayout } from "@/dir-layout";
import type { PackageManager } from "@/workspace";

interface PackageExtras {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  [key: string]: unknown;
}

// Create a temporary workspace directory, deleted when its test file ends at the latest
export function createTempWorkspace(prefix = "muxa-test"): string {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  leftover.add(tempDir);
  return tempDir;
}

// Create a package.json file in a directory
export function createPackageJson(
  rootDir: string,
  relativePath: string,
  name: string,
  extras?: PackageExtras,
): void {
  const packageDir = path.join(rootDir, relativePath);
  fs.mkdirSync(packageDir, { recursive: true });

  const packageJson = {
    name,
    version: "1.0.0",
    ...extras,
  };

  fs.writeFileSync(path.join(packageDir, "package.json"), JSON.stringify(packageJson, null, 2));
}

// Create a temporary directory whose root package.json holds `extras`
export function createRootPackageWorkspace(extras?: PackageExtras): string {
  const dir = createTempWorkspace("muxa-settings");
  createPackageJson(dir, ".", "root", extras);
  return dir;
}

// Write a deno.json, or `file`, in a directory: an object as JSON, a string as it is (comments included)
export function writeDenoConfig(
  rootDir: string,
  relativePath: string,
  config: Record<string, unknown> | string,
  file = "deno.json",
): void {
  const dir = path.join(rootDir, relativePath);
  fs.mkdirSync(dir, { recursive: true });
  const text = typeof config === "string" ? config : JSON.stringify(config, null, 2);
  fs.writeFileSync(path.join(dir, file), text);
}

// Create a pnpm-workspace.yaml file
export function createPnpmWorkspace(rootDir: string, packages: string[]): void {
  const content = `packages:\n${packages.map((p) => `  - '${p}'`).join("\n")}\n`;
  fs.writeFileSync(path.join(rootDir, "pnpm-workspace.yaml"), content);
}

// Create a yarn workspaces configuration in package.json
export function createYarnWorkspace(rootDir: string, packages: string[]): void {
  const packageJson = {
    name: "monorepo",
    version: "1.0.0",
    private: true,
    workspaces: packages,
  };

  fs.writeFileSync(path.join(rootDir, "package.json"), JSON.stringify(packageJson, null, 2));
}

// Create an npm workspaces configuration in package.json
export function createNpmWorkspace(rootDir: string, packages: string[]): void {
  const packageJson = {
    name: "monorepo",
    version: "1.0.0",
    workspaces: packages,
  };

  fs.writeFileSync(path.join(rootDir, "package.json"), JSON.stringify(packageJson, null, 2));
}

// Safely clean up a fixture directory
export function cleanupFixture(dir: string): void {
  deleteFixture(dir, runningRunnerRoots());
}

function deleteFixture(dir: string, runnerRoots: string[]): void {
  if (fs.existsSync(dir)) {
    stopRunnersIn(fs.realpathSync(dir), runnerRoots);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  leftover.delete(dir);
}

// Every temporary directory a test made and has not deleted. tests/delete-temp-dirs.ts runs
// `deleteLeftoverDirs` when a test file ends, so a test that fails, or that deletes nothing,
// leaves none behind
const leftover = new Set<string>();

export function deleteLeftoverDirs(): void {
  if (leftover.size === 0) return;
  const runnerRoots = runningRunnerRoots();
  for (const dir of [...leftover]) deleteFixture(dir, runnerRoots);
}

// Directories made for one test; a test file that calls `deleteAfterTest` runs `deleteCreatedDirs`
// in its `afterEach`
let created: string[] = [];

export function deleteAfterTest(dir: string): string {
  created.push(dir);
  return dir;
}

export function deleteCreatedDirs(): void {
  if (created.length === 0) return;
  const runnerRoots = runningRunnerRoots();
  for (const dir of created) deleteFixture(dir, runnerRoots);
  created = [];
}

export function createRootDir(extras?: PackageExtras): string {
  return deleteAfterTest(createRootPackageWorkspace(extras));
}

export function createTempDir(prefix?: string): string {
  return deleteAfterTest(createTempWorkspace(prefix));
}

/** The Log directory of `cwd`, a directory with no project, for a muxa whose XDG_STATE_HOME is `stateHome` */
export function homeLogDir(cwd: string, stateHome: string): string {
  const before = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = stateHome;
  try {
    return dirLayout(cwd).logDir;
  } finally {
    if (before === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = before;
  }
}

function runningRunnerRoots(): string[] {
  const list = spawnSync(dekitBinaryPath(), ["runner", "list"], { encoding: "utf8" }).stdout ?? "";
  return [...list.matchAll(/^\[running\] .*? root=(\S+)/gm)].flatMap(([, root]) => root ?? []);
}

/** A runner outlives a muxa that a test killed, and the deletion of its root */
function stopRunnersIn(dir: string, runnerRoots: string[]): void {
  for (const root of runnerRoots) {
    if (root === dir || root.startsWith(`${dir}${path.sep}`)) {
      fs.mkdirSync(root, { recursive: true });
      spawnSync(dekitBinaryPath(), ["-C", root, "runner", "stop"]);
    }
  }
}

// Create a basic monorepo structure
export interface MonorepoConfig {
  type: PackageManager;
  packages: Array<{
    path: string;
    name: string;
    scripts?: Record<string, string>;
  }>;
}

export function createMonorepoFixture(config: MonorepoConfig): string {
  const tempDir = createTempWorkspace();

  // Create root package.json or pnpm-workspace.yaml
  const packagePaths = config.packages.map((p) => p.path);

  switch (config.type) {
    case "npm":
      createNpmWorkspace(tempDir, packagePaths);
      break;
    case "yarn":
      createYarnWorkspace(tempDir, packagePaths);
      // Create empty yarn.lock
      fs.writeFileSync(path.join(tempDir, "yarn.lock"), "");
      break;
    case "pnpm":
      createPnpmWorkspace(tempDir, packagePaths);
      // Create empty pnpm-lock.yaml
      fs.writeFileSync(path.join(tempDir, "pnpm-lock.yaml"), "lockfileVersion: '6.0'");
      break;
    case "bun":
      createNpmWorkspace(tempDir, packagePaths); // Bun uses npm-style workspaces
      // Create empty bun.lockb (binary file, just create empty)
      fs.writeFileSync(path.join(tempDir, "bun.lockb"), "");
      break;
    case "deno":
      writeDenoConfig(tempDir, ".", { workspace: packagePaths.map((p) => `./${p}`) });
      break;
  }

  // Create individual packages
  for (const pkg of config.packages) {
    if (config.type === "deno") {
      writeDenoConfig(tempDir, pkg.path, { name: pkg.name, tasks: pkg.scripts ?? {} });
    } else {
      createPackageJson(tempDir, pkg.path, pkg.name, { scripts: pkg.scripts });
    }
  }

  return tempDir;
}

/** A file in place of the Log directory `logDir`, which fails each log-limits check */
export function breakLogDir(logDir: string): void {
  fs.rmSync(logDir, { recursive: true, force: true });
  fs.writeFileSync(logDir, "");
}
