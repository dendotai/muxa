import * as fs from "node:fs";
import * as path from "node:path";
import { afterAll } from "vitest";

const POLL_MS = 50;
const MAX_WAIT_MS = 5000;

// Vitest imports this file again for each test file, so the files found whole live on
// globalThis; parsing every file at each test file's end would read the whole run's coverage
const store = globalThis as { muxaWholeCoverageFiles?: Set<string> };
store.muxaWholeCoverageFiles ??= new Set();
const wholeFiles = store.muxaWholeCoverageFiles;

function isWhole(file: string): boolean {
  if (wholeFiles.has(file)) return true;
  try {
    JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    // A file that is gone is no longer read
    return (error as NodeJS.ErrnoException).code === "ENOENT";
  }
  wholeFiles.add(file);
  return true;
}

function listing(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => path.join(dir, name))
    .sort();
}

// Each muxa and muxad a test starts writes its coverage file into this directory as it exits,
// and Vitest parses every file there once the worker's test files end
// biome-ignore lint/correctness/noEmptyPattern: Vitest passes the suite only as the second argument, after an object pattern of fixtures
afterAll(async ({}, suite) => {
  const dir = process.env.NODE_V8_COVERAGE;
  // Only the integration tests start muxa
  const { filepath } = suite.file;
  if (!dir || !filepath.includes(`${path.sep}integration${path.sep}`)) return;
  const deadline = Date.now() + MAX_WAIT_MS;
  while (!listing(dir).every(isWhole) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
});
