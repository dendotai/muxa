import * as fs from "node:fs";
import * as path from "node:path";
import { type MuxadRunner, stopRunner } from "./kill-others";

/** In the runner root: one empty file per open screen, named after the process id of its muxa */
const SCREENS_DIR = "screens";

const screenFile = (root: string, pid: number | string) =>
  path.join(root, SCREENS_DIR, String(pid));

export function writeScreen(root: string, pid: number): void {
  fs.mkdirSync(path.join(root, SCREENS_DIR), { recursive: true });
  fs.writeFileSync(screenFile(root, pid), "");
}

/** On Detach and on each quit, so muxad keeps a runner whose screens all closed by a choice */
export function removeScreen(root: string, pid: number | string): void {
  fs.rmSync(screenFile(root, pid), { force: true });
}

/**
 * In muxad: a check that deletes each screen whose muxa is gone, and stops the runner when that
 * leaves no screen, since a muxa killed with no chance to clean up cannot stop it (ADR 0014)
 */
export function screenChecker(root: string, runner: MuxadRunner): () => void {
  let stopping = false;
  return () => {
    if (stopping) return;
    let pids: string[];
    try {
      pids = fs.readdirSync(path.join(root, SCREENS_DIR));
    } catch {
      return;
    }
    const gone = pids.filter((pid) => !runs(Number(pid)));
    if (gone.length === 0) return;
    for (const pid of gone) removeScreen(root, pid);
    if (gone.length < pids.length) return;
    stopping = true;
    stopRunner(runner);
  };
}

/** A screen's muxa runs as muxad's user, so `EPERM` names a process that took a gone screen's id */
function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
