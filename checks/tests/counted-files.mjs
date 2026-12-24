import { globSync } from "node:fs";

/** The source files that must be tested, relative to `root`. */
export function countedFiles({ root, include, exclude }) {
  // `**/` matches no folder whose name starts with a dot, such as `.github/`.
  const everywhere = exclude.flatMap((glob) =>
    glob.startsWith("**/") ? [glob, `.*/${glob}`] : [glob],
  );
  return globSync(include, { cwd: root, exclude: everywhere }).sort();
}

export const KINDS = ["lines", "functions", "branches"];
const ONE = { lines: "line", functions: "function", branches: "branch" };
export const amount = (count, kind) => `${count} ${count === 1 ? ONE[kind] : kind}`;
