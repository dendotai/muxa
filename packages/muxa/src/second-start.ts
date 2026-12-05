import type { Comparison, Join } from "./runner";
import type { Ask } from "./utils";

/**
 * Join the runner of the directory (ADR 0010): a process with the same command runs on, or starts
 * again when it ended; a new one starts, and one with another command restarts after a yes.
 * Returns undefined on a No.
 */
export async function joinRunner(
  { start, changed }: Comparison,
  ask: Ask,
): Promise<Join | undefined> {
  for (const { label, current, next } of changed) {
    const question = `${label} already runs "${current}" in this directory. Replace it with "${next}"?`;
    if (!(await ask(question, { default: false }))) return undefined;
  }
  return { start, restart: changed.map(({ taskPath }) => taskPath) };
}
