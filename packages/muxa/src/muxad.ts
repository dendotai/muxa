import { watchExits } from "./kill-others";
import { logLimitsChecker } from "./muxad-files";

const CHECK_INTERVAL_MS = 1000;

/** Check the log sizes once per second, and watch for an exit under `-k`, until dekit stops the task */
export function runMuxad(root: string): void {
  const check = logLimitsChecker(root);
  check();
  setInterval(check, CHECK_INTERVAL_MS);
  watchExits(root);
}
