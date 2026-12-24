import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

/** The content of a bun.lock: JSON with a comma after each last item, which `JSON.parse` refuses. No package here reads that form, because Renovate runs these scripts before an install. */
export const parseLock = (text) => JSON.parse(text.replace(/,(?=\s*[}\]])/g, ""));

/** The project's folder: the nearest one with a bun.lock, from the working folder up, because a Renovate rule can run its tasks from a package's folder. */
export function projectRoot() {
  let folder = process.cwd();
  while (!existsSync(join(folder, "bun.lock"))) {
    const parent = dirname(folder);
    if (parent === folder)
      throw new Error(`${process.cwd()} is in no project: no folder above it has a bun.lock.`);
    folder = parent;
  }
  return folder;
}
