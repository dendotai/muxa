import { confirm } from "@den-ai/yeah-no";
import type { Comparison, Join } from "./runner";

/**
 * Join the runner of the folder (ADR 0010): a process with the same command runs on, or starts
 * again when it ended; a new one starts, and one with another command restarts after a yes.
 * Returns undefined on a No, which is the answer with no terminal on the input.
 */
export async function joinRunner({ start, changed }: Comparison): Promise<Join | undefined> {
  for (const { label, current, next } of changed) {
    const question = `${label} already runs "${current}" in this folder. Replace it with "${next}"?`;
    if (!process.stdin.isTTY) {
      console.error(`${question} (y/N) N`);
      return undefined;
    }
    if (!(await confirm(question, { default: false }))) return undefined;
  }
  return { start, restart: changed.map(({ taskPath }) => taskPath) };
}
