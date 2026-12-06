import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { discoverWorkspaces, type PackageManager, type WorkspaceConfig } from "@/workspace";

/**
 * Runs `run` with an empty executable `manager` script at the front of the PATH it gets,
 * so muxa's `which <manager>` finds it whether or not the real one is installed.
 * Test mode never runs the script.
 */
export async function withFakePackageManager<T>(
  manager: PackageManager,
  run: (PATH: string) => T | Promise<T>,
): Promise<T> {
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), `muxa-fake-${manager}-`));
  try {
    fs.writeFileSync(path.join(binDir, manager), "#!/bin/sh\n", { mode: 0o755 });
    return await run([binDir, process.env.PATH].filter(Boolean).join(path.delimiter));
  } finally {
    fs.rmSync(binDir, { recursive: true, force: true });
  }
}

/** `run` with `process.env.PATH` set to `PATH`, restored after, since muxa finds programs with `which` */
export async function withPath<T>(PATH: string, run: () => T | Promise<T>): Promise<T> {
  const previous = process.env.PATH;
  process.env.PATH = PATH;
  try {
    return await run();
  } finally {
    process.env.PATH = previous;
  }
}

/** The Workspace of `dir` as muxa sees it with `PATH` */
export function discoverWithPath(dir: string, PATH: string): WorkspaceConfig {
  const previous = process.env.PATH;
  process.env.PATH = PATH;
  try {
    return discoverWorkspaces(dir);
  } finally {
    process.env.PATH = previous;
  }
}

/** The Workspace of `dir` with a fake `manager` at the front of PATH */
export function discoverWithFake(manager: PackageManager, dir: string): Promise<WorkspaceConfig> {
  return withFakePackageManager(manager, (PATH) => discoverWithPath(dir, PATH));
}
