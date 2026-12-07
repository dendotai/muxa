import * as fs from "node:fs";
import * as path from "node:path";
import { afterAll } from "vitest";

/**
 * Whether a coverage file that Node writes at a process's exit is not whole yet: Node writes it
 * in place, so an empty file or one that has no closing `}` is still being written
 */
function isPartial(file: string): boolean {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const { size } = fs.fstatSync(fd);
    if (size === 0) return true;
    const last = Buffer.alloc(1);
    fs.readSync(fd, last, 0, 1, size - 1);
    return last.toString() !== "}";
  } catch {
    // A file that is gone is no longer read
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function partialFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => path.join(dir, name))
    .filter(isPartial);
}

// With `autoAttachSubprocess`, each muxa and muxad a test starts writes its coverage into this
// directory as it exits, and Vitest parses every file there once the worker's test files end: a
// muxad still exiting then fails the run with "Unexpected end of JSON input"
afterAll(async () => {
  const dir = process.env.NODE_V8_COVERAGE;
  if (!dir) return;
  const deadline = Date.now() + 5000;
  while (partialFiles(dir).length > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
});
