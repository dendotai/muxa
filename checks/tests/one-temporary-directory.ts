import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function runs(pid: number) {
  try {
    // Signal 0 only asks whether the process is there.
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

/** Vitest's `globalSetup`: every temporary directory of a run lands in one directory, deleted after the run, so a failed test leaves nothing behind either. `tmpdir()` reads `TMPDIR` on each call, and the workers and the programs a test starts inherit it. A run that was stopped by force deletes nothing, so the next run does it. */
export default function setup() {
  const before = process.env.TMPDIR;
  const all = tmpdir();
  for (const name of readdirSync(all)) {
    const [, pid] = name.match(/^test-run-(\d+)-/) ?? [];
    if (!pid || runs(Number(pid))) continue;
    try {
      rmSync(join(all, name), { recursive: true, force: true });
    } catch {
      // It is another user's, or a run that started at the same time deletes it now.
    }
  }
  const run = mkdtempSync(join(all, `test-run-${process.pid}-`));
  process.env.TMPDIR = run;
  return () => {
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
    rmSync(run, { recursive: true, force: true });
  };
}
