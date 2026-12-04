import * as fs from "node:fs";
import * as path from "node:path";
import { cleanupFixture, createRootPackageWorkspace } from "@tests/helpers/fixture-helpers";
import { runMuxa } from "@tests/helpers/muxa-runner";

// Folders a test made or wrote in, deleted after it by `deleteCreated` in each test file's `afterEach`
let created: string[] = [];

export function deleteAfter(dir: string) {
  created.push(dir);
}

export function deleteCreated() {
  created.forEach(cleanupFixture);
  created = [];
}

export function createRootFolder(...extras: Parameters<typeof createRootPackageWorkspace>) {
  const dir = createRootPackageWorkspace(...extras);
  deleteAfter(dir);
  return dir;
}

export const startLine = /=== muxa started [\d-]+ [\d:]+[+-]\d\d:\d\d ===\n/g;
export const logDir = (cwd: string) => path.join(cwd, ".muxa", "logs");
export const readLog = (cwd: string, file: string) =>
  fs.readFileSync(path.join(logDir(cwd), file), "utf-8");
export const readLogs = (cwd: string) =>
  Object.fromEntries(
    fs
      .readdirSync(logDir(cwd))
      .filter((file) => file.endsWith(".log"))
      .map((file) => [file, readLog(cwd, file).replace(startLine, "start ")]),
  );

export const printLog = async (cwd: string, name: string) => {
  const { stdout, stderr } = await runMuxa(["logs", name], { cwd });
  return stdout.replace(startLine, "start ") + stderr;
};
