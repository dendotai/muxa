// Workspace discovery and resolution for muxa

import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { denoWorkspacePatterns, readDenoConfig } from "./deno-config";
import {
  detectPackageManager,
  type PackageManager,
  type PackageManagerInfo,
} from "./package-manager";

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
  /** The package manager of the root, which runs each script */
  packageManager: PackageManagerInfo;
}

/**
 * Discover workspace packages in `root`, the current directory by default
 */
export function discoverWorkspaces(root = process.cwd()): WorkspaceConfig {
  const packages = new Map<string, WorkspaceInfo>();

  const packageManagerInfo = detectPackageManager(root);
  const packageManager = packageManagerInfo.type;
  // A manager that is not installed still decides which file lists the packages
  const namedManager =
    packageManagerInfo.missing ?? (packageManagerInfo.isFallback ? null : packageManager);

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
    switch (packageManager) {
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
    if (workspacePatterns.length > 0) workspaceType = packageManager;
  }

  // A Deno package can hold a deno.json, a package.json, or both
  const readName = packageManager === "deno" ? denoPackageName : packageJsonName;

  // Collect packages if workspace patterns were found
  if (workspacePatterns.length > 0) {
    mergeMaps(packages, collectPackages(root, workspacePatterns, readName));
  }

  // Always add root package if it exists (even without workspace config)
  const rootPackageJsonPath = path.join(root, "package.json");
  const isRootPackage = fs.existsSync(rootPackageJsonPath)
    ? isValidJson(rootPackageJsonPath)
    : packageManager === "deno" && readDenoConfig(root) !== null;
  if (isRootPackage) {
    const name = readName(root);
    const info: WorkspaceInfo = { name: name ?? "root", path: ".", dirName: path.basename(root) };
    packages.set(".", info);
    if (name) packages.set(name, info);
  }

  return { packages, root, type: workspaceType, packageManager: packageManagerInfo };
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

  // Only map by directory name if it's unambiguous
  for (const [dirName, infos] of dirNameConflicts.entries()) {
    if (infos.length === 1) {
      const info = infos[0];
      if (info) {
        packages.set(dirName, info);
      }
    }
  }

  return packages;
}
