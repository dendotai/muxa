import * as fs from "node:fs";
import * as path from "node:path";
import { type MuxadRunner, STOP_AGAIN_MS } from "./kill-others";

/** In the runner root: one empty file per open screen, named after the process id of its muxa */
const SCREENS_DIR = "screens";

export function writeScreen(root: string, pid: number): void {
  fs.mkdirSync(path.join(root, SCREENS_DIR), { recursive: true });
  fs.writeFileSync(path.join(root, SCREENS_DIR, String(pid)), "");
}

/** On Detach and on each quit, so muxad keeps a runner whose screens all closed by a choice */
export function removeScreen(root: string, pid: number): void {
  fs.rmSync(path.join(root, SCREENS_DIR, String(pid)), { force: true });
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
    for (const pid of gone) fs.rmSync(path.join(root, SCREENS_DIR, pid), { force: true });
    if (gone.length < pids.length) return;
    stopping = true;
    runner.stop();
    setInterval(() => runner.stop(), STOP_AGAIN_MS);
  };
}

/** `EPERM` answers for a process of another user, which still runs */
function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
