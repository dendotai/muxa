// The Workspace: the packages of the directory muxa runs in, and how it runs their scripts

import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { denoTaskNames, denoWorkspacePatterns, readDenoConfig } from "./deno-config";
import { topLevelKeyLine } from "./json-key-line";
import type { PackageCommand, ParsedCommand, ScriptCommand } from "./parser";
import { quotedWord } from "./shell";

export type PackageManager = "npm" | "yarn" | "pnpm" | "bun" | "deno";

/** npm cannot run a deno.json task, so a start that runs tasks stops when Deno is missing */
export const DENO_MISSING_ERROR =
  "Deno is not installed, and muxa runs the tasks with deno task. Install Deno: https://docs.deno.com/runtime/getting_started/installation/";

export interface WorkspaceInfo {
  /** Package name from package.json */
  name: string;
  /** Relative path from workspace root */
  path: string;
  /** Directory name (basename of path) */
  dirName: string;
}

export interface WorkspaceConfig {
  /** All discovered workspace packages */
  packages: Map<string, WorkspaceInfo>;
  /** Root directory of the workspace */
  root: string;
  /** Type of workspace configuration found */
  type: PackageManager | null;
  /** The manager a lockfile, a Deno config, or the `packageManager` field names, even when it is not in PATH */
  namedManager: PackageManager | null;
  /** The manager that runs each script: npm when none is named or the named one is not in PATH, but never for Deno */
  scriptManager: PackageManager;
  /** Deno runs the scripts and is not in PATH, so a script cannot run */
  denoMissing: boolean;
  /** The warning for a named manager that is not in PATH, which a start that runs scripts prints */
  fallbackWarning?: string;
}

/**
 * Discover workspace packages in `root`, the current directory by default
 */
export function discoverWorkspaces(root = process.cwd()): WorkspaceConfig {
  const packages = new Map<string, WorkspaceInfo>();

  const namedManager = detectNamedManager(root);
  const named = namedManager ?? "npm";
  const namedInPath = isInPath(named);
  // npm cannot run a deno.json task, so a missing deno stays deno and a start that runs tasks stops
  const fallsBack = !namedInPath && named !== "npm" && named !== "deno";
  const scriptManager: PackageManager = fallsBack ? "npm" : named;

  let workspaceType: PackageManager | null = null;
  let workspacePatterns: string[] = [];

  const pnpmWorkspacePath = path.join(root, "pnpm-workspace.yaml");
  // A repo with a Deno and a pnpm workspace keeps pnpm's list (#57)
  const readsPnpmFile = namedManager === null || namedManager === "pnpm" || namedManager === "deno";
  if (readsPnpmFile && fs.existsSync(pnpmWorkspacePath)) {
    workspaceType = "pnpm";
    workspacePatterns = parsePnpmWorkspace(pnpmWorkspacePath);
  } else {
    // If no pnpm workspace config, check based on package manager
    switch (scriptManager) {
      case "npm":
      case "yarn":
      case "bun":
      case "pnpm":
        workspacePatterns = packageJsonWorkspacePatterns(root);
        break;
      case "deno": {
        // Deno also reads npm-style workspaces in package.json
        const denoPatterns = denoWorkspacePatterns(readDenoConfig(root));
        workspacePatterns =
          denoPatterns.length > 0 ? denoPatterns : packageJsonWorkspacePatterns(root);
        break;
      }
    }
    if (workspacePatterns.length > 0) workspaceType = scriptManager;
  }

  // A Deno package can hold a deno.json, a package.json, or both
  const readName = scriptManager === "deno" ? denoPackageName : packageJsonName;

  // Collect packages if workspace patterns were found
  if (workspacePatterns.length > 0) {
    mergeMaps(packages, collectPackages(root, workspacePatterns, readName));
  }

  // Always add root package if it exists (even without workspace config)
  const rootPackageJsonPath = path.join(root, "package.json");
  const isRootPackage = fs.existsSync(rootPackageJsonPath)
    ? isValidJson(rootPackageJsonPath)
    : scriptManager === "deno" && readDenoConfig(root) !== null;
  if (isRootPackage) {
    const name = readName(root);
    const info: WorkspaceInfo = { name: name ?? "root", path: ".", dirName: path.basename(root) };
    packages.set(".", info);
    if (name) packages.set(name, info);
  }

  return {
    packages,
    root,
    type: workspaceType,
    namedManager,
    scriptManager,
    denoMissing: named === "deno" && !namedInPath,
    ...(fallsBack && {
      fallbackWarning: `${named} is not in PATH, so muxa runs scripts with npm.`,
    }),
  };
}

/** Each package once: `config.packages` holds a package under each name and path it answers to */
export function uniquePackages(config: WorkspaceConfig): WorkspaceInfo[] {
  return [...new Set(config.packages.values())];
}

/**
 * Resolve a package identifier to workspace info
 */
export function resolvePackage(identifier: string, config: WorkspaceConfig): WorkspaceInfo {
  const info = config.packages.get(identifier);

  if (!info) {
    const uniqueInfos = uniquePackages(config);

    const matches = uniqueInfos.filter((value) => value.dirName === identifier);

    if (matches.length > 1) {
      const paths = matches.map((m) => `  - ${m.name} (${m.path})`).join("\n");
      throw new Error(
        `Ambiguous package identifier '${identifier}'\nFound multiple matches:\n${paths}\nPlease use the full package name or path.`,
      );
    }

    // List available packages
    const availablePackages = Array.from(new Set(uniqueInfos.map((p) => p.name))).sort();

    throw new Error(
      `Package '${identifier}' not found in workspace\nAvailable packages: ${availablePackages.join(
        ", ",
      )}`,
    );
  }

  return info;
}

/** A `-s` or `-w` command as the parser gives it */
export type ScriptOrPackageCommand =
  | Pick<ScriptCommand, "type" | "target" | "script">
  | Pick<PackageCommand, "type" | "target" | "command">;

/** How a `-s` or `-w` command runs: the command, the Package directory, and the Package */
export interface CommandInPackage {
  command: string;
  dir: string;
  info: WorkspaceInfo;
}

export const NO_WORKSPACE_CONFIG_ERROR =
  "No workspace configuration found\n" +
  "Please ensure you're in a monorepo root with workspaces configured";

/**
 * The command and Package directory of each command, in its order. Before any of them, throws
 * the Deno-missing error when one runs a script, then the error for a missing workspace config when
 * one needs it (`-s .` runs a root script, which needs none). Then throws, for each command in turn,
 * the error for an unknown Package and for a missing script or Deno task.
 */
export function packageCommands(
  workspace: WorkspaceConfig,
  commands: readonly ScriptOrPackageCommand[],
): CommandInPackage[] {
  if (workspace.denoMissing && commands.some((cmd) => cmd.type === "script")) {
    throw new Error(DENO_MISSING_ERROR);
  }
  const needsConfig = commands.some((cmd) => cmd.type === "workspace" || cmd.target !== ".");
  if (needsConfig && workspace.type === null) throw new Error(NO_WORKSPACE_CONFIG_ERROR);

  return commands.map((cmd) => {
    const info = resolvePackage(cmd.target, workspace);
    const dir = path.join(workspace.root, info.path);
    if (cmd.type === "workspace") return { command: cmd.command, dir, info };
    if (workspace.scriptManager === "deno") {
      validateDenoTask(cmd.script, dir, info.name, workspace.root);
    } else {
      validateScript(cmd.script, dir, info.name);
    }
    const command = `${runCommand(workspace.scriptManager)} ${quotedWord(cmd.script)}`;
    return { command, dir, info };
  });
}

/** The warning a start prints before it runs scripts with npm in place of the named manager */
export function startWarning(
  workspace: WorkspaceConfig,
  commands: readonly Pick<ParsedCommand, "type">[],
): string | undefined {
  return commands.some(({ type }) => type === "script") ? workspace.fallbackWarning : undefined;
}

/**
 * The scripts of the root `package.json`, and the manager whose run command a script that muxa
 * migrate writes uses: the named one even when it is not in PATH, because the script runs on other
 * machines, or npm when none is named
 */
export function rootScripts(workspace: WorkspaceConfig): {
  scripts: Record<string, string>;
  manager: PackageManager;
} {
  const { scripts } = readPackageScripts(path.join(workspace.root, "package.json"));
  return { scripts, manager: workspace.namedManager ?? "npm" };
}

export function runCommand(manager: PackageManager): string {
  return manager === "deno" ? "deno task" : `${manager} run`;
}

/**
 * List all workspace packages in a formatted way
 */
export function formatWorkspaceList(config: WorkspaceConfig): string {
  const uniqueInfos = uniquePackages(config);

  if (uniqueInfos.length === 0) {
    return "No workspaces found in current directory";
  }

  const typeStr = config.type ? ` (using ${config.type} workspaces)` : "";
  let output = `Found ${uniqueInfos.length} workspace${uniqueInfos.length === 1 ? "" : "s"}${typeStr}:\n`;

  // Sort by path for consistent output
  uniqueInfos.sort((a, b) => a.path.localeCompare(b.path));

  // Calculate column widths
  const maxNameLength = Math.max(...uniqueInfos.map((info) => info.name.length));

  for (const info of uniqueInfos) {
    const paddedName = info.name.padEnd(maxNameLength + 2);
    output += `  ${paddedName} ${info.path}\n`;
  }

  return output.trimEnd();
}

// Helper functions

/**
 * Merges entries from source Map into target Map
 * @param target - Map to merge into (will be mutated)
 * @param source - Map to merge from
 */
function mergeMaps<K, V>(target: Map<K, V>, source: Map<K, V>): void {
  for (const [key, value] of source) {
    target.set(key, value);
  }
}

/**
 * Extract workspace patterns from package.json
 * @internal Exported for testing
 */
export function getWorkspacePatternsFromPackageJson(packageJson: {
  workspaces?: string[] | { packages?: string[] };
}): string[] {
  if (Array.isArray(packageJson.workspaces)) {
    return packageJson.workspaces;
  } else if (packageJson.workspaces?.packages) {
    return packageJson.workspaces.packages;
  }
  return [];
}

/** The `name` of the package.json in `dir`, or null when it has none or cannot be read */
function packageJsonName(dir: string): string | null {
  const pkgJsonPath = path.join(dir, "package.json");
  if (!fs.existsSync(pkgJsonPath)) return null;
  try {
    const name: unknown = JSON.parse(fs.readFileSync(pkgJsonPath, "utf-8")).name;
    return typeof name === "string" && name !== "" ? name : null;
  } catch (e) {
    if (process.env.MUXA_DEBUG) {
      console.error(`[workspace] Failed to read package.json at ${pkgJsonPath}:`, e);
    }
    return null;
  }
}

/** The patterns of the `workspaces` field of the root package.json, or none when it cannot be read */
function packageJsonWorkspacePatterns(root: string): string[] {
  const rootPackageJsonPath = path.join(root, "package.json");
  if (!fs.existsSync(rootPackageJsonPath)) return [];
  try {
    return getWorkspacePatternsFromPackageJson(
      JSON.parse(fs.readFileSync(rootPackageJsonPath, "utf-8")),
    );
  } catch (e) {
    if (process.env.MUXA_DEBUG) {
      console.error(`[workspace] Failed to read root package.json:`, e);
    }
    return [];
  }
}

function isValidJson(file: string): boolean {
  try {
    JSON.parse(fs.readFileSync(file, "utf-8"));
    return true;
  } catch (e) {
    if (process.env.MUXA_DEBUG) console.error(`[workspace] Failed to read ${file}:`, e);
    return false;
  }
}

/** A Deno package's name: deno.json `name`, then package.json `name` */
function denoPackageName(dir: string): string | null {
  const name = readDenoConfig(dir)?.name;
  return typeof name === "string" && name !== "" ? name : packageJsonName(dir);
}

/** The `packages` patterns of a pnpm-workspace.yaml, or none when it cannot be read */
function parsePnpmWorkspace(filePath: string): string[] {
  try {
    const doc: unknown = parseYaml(fs.readFileSync(filePath, "utf-8"));
    const packages =
      doc !== null && typeof doc === "object" && "packages" in doc ? doc.packages : undefined;
    if (!Array.isArray(packages)) return [];
    return packages.filter((p): p is string => typeof p === "string" && p !== "");
  } catch (e) {
    if (process.env.MUXA_DEBUG) console.error(`[workspace] Failed to read ${filePath}:`, e);
    return [];
  }
}

/**
 * Discovers packages in a workspace based on glob patterns and returns a map of all possible identifiers to packages.
 *
 * @param root - Root directory of the workspace
 * @param patterns - Glob patterns from workspace configuration (e.g., ["packages/*", "apps/*"])
 * @returns Map with multiple keys per package for flexible access (by name, path, or directory name if unambiguous)
 *
 * @example
 * // Given structure:
 * // packages/core/package.json (name: "@org/core")
 * // packages/utils/package.json (name: "@org/utils")
 *
 * const packages = collectPackages("/project", ["packages/*"]);
 * // Returns Map with entries:
 * // "@org/core" → WorkspaceInfo
 * // "@org/utils" → WorkspaceInfo
 * // "packages/core" → WorkspaceInfo
 * // "packages/utils" → WorkspaceInfo
 * // "./packages/core" → WorkspaceInfo
 * // "./packages/utils" → WorkspaceInfo
 * // "core" → WorkspaceInfo (only if no other package has dirName "core")
 * // "utils" → WorkspaceInfo (only if no other package has dirName "utils")
 */
function collectPackages(
  root: string,
  patterns: string[],
  readName: (dir: string) => string | null,
): Map<string, WorkspaceInfo> {
  const packages = new Map<string, WorkspaceInfo>();
  const allPackageInfos: WorkspaceInfo[] = [];

  const addPackage = (pkgPath: string) => {
    if (!fs.existsSync(pkgPath) || !fs.statSync(pkgPath).isDirectory()) return;
    const name = readName(pkgPath);
    if (name) {
      allPackageInfos.push({
        name,
        path: path.relative(root, pkgPath),
        dirName: path.basename(pkgPath),
      });
    }
  };

  // Every package manager skips node_modules
  const glob = (globs: string[]) =>
    fs
      .globSync(globs, { cwd: root, exclude: ["**/node_modules", "**/node_modules/**"] })
      .map((p) => path.normalize(p));
  const dirs = new Set(glob(patterns.filter((p) => !p.startsWith("!"))));
  // A `!` pattern removes the directories it matches, not the packages inside them, as npm and pnpm do,
  // wherever it stands (docs/limitations.md)
  const negated = patterns.filter((p) => p.startsWith("!")).map((p) => p.slice(1));
  for (const dir of glob(negated)) dirs.delete(dir);
  // The root is listed on its own, after the workspace's packages
  dirs.delete(".");
  for (const dir of [...dirs].sort()) addPackage(path.join(root, dir));

  // Now map all packages, checking for conflicts
  const dirNameConflicts = new Map<string, WorkspaceInfo[]>();

  for (const info of allPackageInfos) {
    // Always map by package name (should be unique)
    packages.set(info.name, info);

    // Always map by path (should be unique)
    packages.set(info.path, info);
    packages.set(`./${info.path}`, info);

    const conflicts = dirNameConflicts.get(info.dirName) ?? [];
    conflicts.push(info);
    dirNameConflicts.set(info.dirName, conflicts);
  }

  const names = new Set(allPackageInfos.map((info) => info.name));
  for (const [dirName, infos] of dirNameConflicts.entries()) {
    if (infos.length === 1 && !names.has(dirName)) {
      const info = infos[0];
      if (info) {
        packages.set(dirName, info);
      }
    }
  }

  return packages;
}

/**
 * The manager the directory names, in this order: a lockfile, a Deno config, the `packageManager`
 * field. Null when nothing names one.
 */
function detectNamedManager(root: string): PackageManager | null {
  return (
    detectFromLockfile(root) ?? (isDenoRoot(root) ? "deno" : null) ?? detectFromPackageJson(root)
  );
}

function detectFromLockfile(rootDir: string): PackageManager | null {
  const lockfiles: Array<[string, PackageManager]> = [
    ["bun.lock", "bun"],
    ["bun.lockb", "bun"],
    ["yarn.lock", "yarn"],
    ["pnpm-lock.yaml", "pnpm"],
    ["package-lock.json", "npm"],
  ];

  for (const [lockfile, manager] of lockfiles) {
    if (fs.existsSync(path.join(rootDir, lockfile))) {
      return manager;
    }
  }

  return null;
}

/**
 * A Deno repo often has no deno.lock until it has dependencies, so a `workspace` field counts
 * too, and so does a deno.json with no package.json, where npm runs nothing
 */
function isDenoRoot(rootDir: string): boolean {
  if (fs.existsSync(path.join(rootDir, "deno.lock"))) return true;
  const config = readDenoConfig(rootDir);
  if (config && !fs.existsSync(path.join(rootDir, "package.json"))) return true;
  return denoWorkspacePatterns(config).length > 0;
}

function detectFromPackageJson(rootDir: string): PackageManager | null {
  const packageJsonPath = path.join(rootDir, "package.json");
  if (!fs.existsSync(packageJsonPath)) {
    return null;
  }

  try {
    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf-8"));
    if (packageJson.packageManager) {
      // Extract the package manager name from strings like "pnpm@8.0.0"
      const match = packageJson.packageManager.match(/^(npm|yarn|pnpm|bun)@/);
      if (match) {
        return match[1] as PackageManager;
      }
    }
  } catch (e) {
    if (process.env.MUXA_DEBUG) {
      console.error("Failed to read package.json:", e);
    }
  }

  return null;
}

interface ScriptInfo {
  scripts: Record<string, string>;
  /** 1-based */
  scriptsLine?: number;
}

/** The scripts of a package.json, and the line of its `scripts` key */
function readPackageScripts(packageJsonPath: string): ScriptInfo {
  if (!fs.existsSync(packageJsonPath)) {
    throw new Error(`Package.json not found at ${packageJsonPath}`);
  }

  const content = fs.readFileSync(packageJsonPath, "utf-8");
  const packageJson = JSON.parse(content);

  const scripts = packageJson.scripts || {};
  return { scripts, scriptsLine: topLevelKeyLine(content, "scripts") };
}

function validateScript(scriptName: string, packagePath: string, packageName: string): void {
  const packageJsonPath = path.join(packagePath, "package.json");
  const { scripts, scriptsLine } = readPackageScripts(packageJsonPath);

  if (!scripts[scriptName]) {
    const availableScripts = Object.keys(scripts).sort();

    let errorMessage = `Script '${scriptName}' not found in ${packageName} (${fileAtLine(packageJsonPath, scriptsLine)})`;

    if (availableScripts.length > 0) {
      errorMessage += `\nAvailable scripts: ${availableScripts.join(", ")}`;
    } else {
      errorMessage += `\nNo scripts defined in package.json`;
    }

    throw new Error(errorMessage);
  }
}

/**
 * Check a task the way `deno task` finds it: the member's deno.json tasks, its package.json
 * scripts, then the root deno.json tasks
 */
function validateDenoTask(
  taskName: string,
  packagePath: string,
  packageName: string,
  rootDir: string,
): void {
  const memberConfig = readDenoConfig(packagePath);
  const packageJsonPath = path.join(packagePath, "package.json");
  const packageScripts = fs.existsSync(packageJsonPath)
    ? readPackageScripts(packageJsonPath)
    : null;
  const rootConfig =
    path.resolve(rootDir) === path.resolve(packagePath) ? null : readDenoConfig(rootDir);

  const available = new Set([
    ...denoTaskNames(memberConfig),
    ...Object.keys(packageScripts?.scripts ?? {}),
    ...denoTaskNames(rootConfig),
  ]);
  if (available.has(taskName)) return;

  const where = memberConfig
    ? fileAtLine(memberConfig.file, memberConfig.tasksLine)
    : fileAtLine(packageJsonPath, packageScripts?.scriptsLine);
  let errorMessage = `Task '${taskName}' not found in ${packageName} (${where})`;
  if (rootConfig && denoTaskNames(rootConfig).length > 0) {
    errorMessage += ` or in the root tasks (${fileAtLine(rootConfig.file, rootConfig.tasksLine)})`;
  }
  errorMessage +=
    available.size > 0
      ? `\nAvailable tasks: ${[...available].sort().join(", ")}`
      : "\nNo tasks defined";
  throw new Error(errorMessage);
}

/** `file:line`, which an editor's terminal opens at that line */
function fileAtLine(file: string, line: number | undefined): string {
  return line ? `${file}:${line}` : file;
}

/** Whether a `PATH` directory holds the program, read with no `which`, which Windows lacks */
function isInPath(packageManager: PackageManager): boolean {
  const extensions =
    process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";") : [""];
  return (
    (process.env.PATH ?? "")
      .split(path.delimiter)
      // A Windows PATH entry can hold its directory in double quotes
      .map((dir) => dir.replace(/^"(.*)"$/, "$1"))
      .filter(Boolean)
      .some((dir) =>
        extensions.some((ext) => isExecutableFile(path.join(dir, packageManager + ext))),
      )
  );
}

function isExecutableFile(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
