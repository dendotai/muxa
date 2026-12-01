import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { PackageManager } from "@/package-manager";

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
