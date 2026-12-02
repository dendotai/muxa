// Package manager detection and script execution

import { execSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

import { denoTaskNames, denoWorkspacePatterns, readDenoConfig } from "./deno-config";

export type PackageManager = "npm" | "yarn" | "pnpm" | "bun" | "deno";

/** npm cannot run a deno.json task, so a start that runs tasks stops when Deno is missing */
export const DENO_MISSING_ERROR =
  "Deno is not installed, and muxa runs the tasks with deno task. Install Deno: https://docs.deno.com/runtime/getting_started/installation/";

export interface PackageManagerInfo {
  /** Detected package manager */
  type: PackageManager;
  /** Whether the binary is available in PATH */
  available: boolean;
  /** Command to run scripts */
  runCommand: string;
  /** Whether muxa uses npm because nothing named a manager or the named one is not in PATH */
  isFallback: boolean;
  /** The detected manager that is not in PATH, when muxa fell back to npm for it */
  missing?: PackageManager;
}

/**
 * Detect the package manager from lockfiles
 */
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

/**
 * Detect the package manager from package.json packageManager field
 */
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
    // Ignore errors reading package.json
    if (process.env.MUXA_DEBUG) {
      console.error("Failed to read package.json:", e);
    }
  }

  return null;
}

/**
 * Detect the package manager used in the current project
 */
export function detectPackageManager(rootDir: string = process.cwd()): PackageManagerInfo {
  let isFallback = false;

  // 1. Check lockfiles (highest priority)
  let detectedType = detectFromLockfile(rootDir);

  if (!detectedType && isDenoRoot(rootDir)) {
    detectedType = "deno";
  }

  // 2. Check packageManager field in package.json
  if (!detectedType) {
    detectedType = detectFromPackageJson(rootDir);
  }

  // 3. Fall back to npm if nothing detected
  if (!detectedType) {
    detectedType = "npm";
    isFallback = true;
  }

  // Check if the detected package manager is available
  const available = isPackageManagerAvailable(detectedType);

  // npm cannot run a deno.json task, so a missing deno stays deno and the start exits
  let missing: PackageManager | undefined;
  if (!available && detectedType !== "npm" && detectedType !== "deno") {
    missing = detectedType;
    detectedType = "npm";
    isFallback = true;
  }

  // Get the run command for the package manager
  const runCommand = getRunCommand(detectedType);

  return {
    type: detectedType,
    available,
    runCommand,
    isFallback,
    missing,
  };
}

/**
 * Get the command to run scripts for a package manager
 */
export function getRunCommand(packageManager: PackageManager): string {
  switch (packageManager) {
    case "npm":
      return "npm run";
    case "yarn":
      return "yarn run";
    case "pnpm":
      return "pnpm run";
    case "bun":
      return "bun run";
    case "deno":
      return "deno task";
  }
}

/**
 * Read scripts from a package.json file
 */
export interface ScriptInfo {
  /** Available scripts in package.json */
  scripts: Record<string, string>;
  /** Line number where scripts section starts */
  scriptsLine?: number;
}

export function readPackageScripts(packageJsonPath: string): ScriptInfo {
  if (!fs.existsSync(packageJsonPath)) {
    throw new Error(`Package.json not found at ${packageJsonPath}`);
  }

  const content = fs.readFileSync(packageJsonPath, "utf-8");
  const packageJson = JSON.parse(content);

  const scripts = packageJson.scripts || {};

  // Try to find the line number of the scripts section
  let scriptsLine: number | undefined;
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    // Match "scripts" with any quote style using regex
    const line = lines[i];
    if (line && /["']scripts["']/.test(line)) {
      scriptsLine = i + 1; // 1-based line numbers
      break;
    }
  }

  return { scripts, scriptsLine };
}

/**
 * Validate that a script exists and return helpful error if not
 */
export function validateScript(scriptName: string, packagePath: string, packageName: string): void {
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
export function validateDenoTask(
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

// Helper functions

/** `file:line`, which an editor's terminal opens at that line */
function fileAtLine(file: string, line: number | undefined): string {
  return line ? `${file}:${line}` : file;
}

function isPackageManagerAvailable(packageManager: PackageManager): boolean {
  try {
    execSync(`which ${packageManager}`, {
      stdio: "ignore",
      env: process.env, // Pass current environment including modified PATH
    });
    return true;
  } catch {
    return false;
  }
}
