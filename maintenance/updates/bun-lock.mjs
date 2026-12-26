import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** The content of a bun.lock: JSON with a comma after each last item, which `JSON.parse` refuses. No package here reads that form, because Renovate runs these scripts before an install. */
export const parseLock = (text) =>
  // A string is matched first and stays as it is, with a comma in it too.
  JSON.parse(text.replace(/("(?:[^"\\]|\\.)*")|,(?=\s*[}\]])/g, (_, string = "") => string));

/** The project's folder: the nearest one with a bun.lock, from the working folder up, because a Renovate rule can run its tasks from a package's folder. `.github` has a bun.lock of its own and is no project. */
export function projectRoot() {
  let folder = process.cwd();
  while (basename(folder) === ".github" || !existsSync(join(folder, "bun.lock"))) {
    const parent = dirname(folder);
    if (parent === folder)
      throw new Error(`${process.cwd()} is in no project: no folder above it has a bun.lock.`);
    folder = parent;
  }
  return folder;
}

/** The package names in a key of bun.lock's `packages`, which is the package's path in node_modules: `vite/ws` is the `ws` that only `vite` sees, `@acme/web/zod` the `zod` of the workspace `@acme/web`. */
export const namesInKey = (key) => key.match(/(@[^/]+\/)?[^/@]+/g);

/** The key of the package that `name` means for the package at `path` (its names, outermost first), undefined when none is installed. Node takes the nearest node_modules up the tree, and the keys mirror that tree. */
export const installedKey = (packages, path, name) => {
  for (let depth = path.length; depth >= 0; depth--) {
    const key = [...path.slice(0, depth), name].join("/");
    if (packages[key]) return key;
  }
};
