import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Vitest's `globalSetup`: every temporary directory of a run lands in one directory, deleted after the run, so a failed test leaves nothing behind either. `tmpdir()` reads `TMPDIR` on each call, and the workers and the programs a test starts inherit it. */
export default function setup() {
  const before = process.env.TMPDIR;
  const run = mkdtempSync(join(tmpdir(), "vitest-run-"));
  process.env.TMPDIR = run;
  return () => {
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
    rmSync(run, { recursive: true, force: true });
  };
}
