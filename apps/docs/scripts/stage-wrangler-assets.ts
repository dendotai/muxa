// Wrangler serves `dist/site` as the host root. The prerender writes the docs to `dist/client` without the base path in its file paths, while every link carries it, so the files move under the base path here.
import { cpSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { basePath, siteRoot } from "../base-path";

const appDir = join(import.meta.dir, "..");
const siteDir = join(appDir, "dist/site");

rmSync(siteDir, { recursive: true, force: true });
cpSync(join(appDir, "dist/client"), join(siteDir, basePath), { recursive: true });
writeFileSync(
  join(siteDir, "_redirects"),
  `${siteRoot} ${basePath} 302\n${siteRoot}/ ${basePath} 302\n`,
);
