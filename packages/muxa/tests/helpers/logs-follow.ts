import * as fs from "node:fs";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { cleanupFixture, createRootPackageWorkspace } from "@tests/helpers/fixture-helpers";

export const START_1 = "=== muxa started 2026-01-31 09:30:00+01:00 ===\n";
export const START_2 = "=== muxa started 2026-01-31 10:00:00+01:00 ===\n";

/** Longer than muxa waits before it looks at the log files again */
export const NEXT_LOOK_MS = 400;

/** More than a pipe and the buffers of muxa and its reader hold */
export const FILLER = `${"f".repeat(98)}\r\n`.repeat(4000);
export const asPrinted = (text: string) => text.replaceAll("\r\n", "\n");

// Folders a test made, deleted after it by `deleteCreated` in each test file's `afterEach`
let created: string[] = [];

export function deleteCreated() {
  created.forEach(cleanupFixture);
  created = [];
}

export function project(files: Record<string, string>, settings?: object) {
  const cwd = createRootPackageWorkspace(settings && { muxa: settings });
  created.push(cwd);
  const dir = path.join(cwd, ".muxa", "logs");
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), text);
  const log = path.join(dir, "web.log");
  return { cwd, log, append: (text: string | Buffer) => fs.appendFileSync(log, text) };
}

/**
 * As muxa rotates a log file, with this output of the process added during the copy, and `lost`
 * added after it, which the rotation loses
 */
export async function rotate(
  log: string,
  meanwhile = "",
  pause: number | (() => Promise<void>) = 0,
  lost = "",
) {
  fs.rmSync(`${log}.1`, { force: true });
  fs.copyFileSync(log, `${log}.1.tmp`);
  fs.renameSync(`${log}.1.tmp`, `${log}.1`);
  fs.appendFileSync(log, meanwhile);
  fs.appendFileSync(`${log}.1`, meanwhile);
  fs.appendFileSync(log, lost);
  await (typeof pause === "number" ? sleep(pause) : pause());
  fs.truncateSync(log);
}
