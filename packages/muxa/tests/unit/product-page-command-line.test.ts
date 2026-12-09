// The product page names the processes of its command line with its own rule, since muxa's rule
// reads the packages from the disk. This compares the two in a monorepo laid out as the page's
// sample project is.
import * as fs from "node:fs";
import * as path from "node:path";
import {
  cleanupFixture,
  createNpmWorkspace,
  createPackageJson,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { startProcesses } from "@tests/helpers/start-config";
import { afterEach, beforeEach, expect, it } from "vitest";
import { shellWords } from "@/shell";
// biome-ignore lint/style/noRestrictedImports: the rules of the page are a module of another app, reached through its index.ts
import { readCommandLine } from "../../../../apps/web/src/command-line";

let dir: string;
beforeEach(() => {
  dir = createTempWorkspace("corner-shop");
  createNpmWorkspace(dir, ["api", "web"]);
  for (const name of ["api", "web"]) {
    createPackageJson(dir, name, name, { scripts: { dev: "serve" } });
  }
  const rootFile = path.join(dir, "package.json");
  const root = JSON.parse(fs.readFileSync(rootFile, "utf8"));
  fs.writeFileSync(rootFile, JSON.stringify({ ...root, scripts: { dev: "muxa" } }));
});
afterEach(() => cleanupFixture(dir));

it.each([
  'muxa -s api dev -s web dev -c "docker compose up postgres" db',
  "muxa -s api dev backend -s ./web dev -s . dev",
  "muxa -w api 'npx tsc -w' -w web ls files -c 'npm test' -c htop top",
  "muxa 'npm run dev' -k htop",
])(
  "%s starts processes with the tab names, commands and directories the page gives them",
  async (text) => {
    const reading = readCommandLine(text);
    const root = fs.realpathSync(dir);
    const { processes, error } = await startProcesses(shellWords(text).slice(1), dir);
    expect(error).toBeNull();
    expect("processes" in reading && reading.processes).toEqual(
      processes?.map(({ name, command, dir: processDir }) => ({
        tabName: name,
        command,
        ...(processDir !== root && { dir: path.relative(root, processDir) }),
      })),
    );
  },
);

it("names an image as the page does", async () => {
  const text = "muxa -i A=1 ghcr.io/acme/cache:1.2 -i redis:7 -i postgres@sha256:abc db";
  const reading = readCommandLine(text);
  const { processes } = await startProcesses(shellWords(text).slice(1), dir);
  expect("processes" in reading && reading.processes.map(({ tabName }) => tabName)).toEqual(
    processes?.map(({ name }) => name),
  );
});
