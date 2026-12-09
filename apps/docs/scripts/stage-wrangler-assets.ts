// Wrangler serves `dist/site` as the host root. Each app's prerender writes its files to its own `dist/client` without the base path in its file paths, while every link carries it, so the files of both apps move under their base paths here.
import { cpSync, rmSync } from "node:fs";
import { join } from "node:path";
import { basePath as productPagePath } from "../../web/base-path";
import { basePath } from "../base-path";

const appDir = join(import.meta.dir, "..");
const siteDir = join(appDir, "dist/site");

rmSync(siteDir, { recursive: true, force: true });
cpSync(join(appDir, "../web/dist/client"), join(siteDir, productPagePath), { recursive: true });
cpSync(join(appDir, "dist/client"), join(siteDir, basePath), { recursive: true });
