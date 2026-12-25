import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, createLogger } from "vite";
import { afterEach, expect, test, vi } from "vitest";
import { failOnBuildWarning } from "./fail-on-build-warning.ts";

afterEach(() => vi.unstubAllEnvs());

/** Builds one module and gives the lines the build warned with. */
async function buildModule(code) {
  const root = mkdtempSync(join(tmpdir(), "build-warning-"));
  writeFileSync(join(root, "index.js"), code);
  const customLogger = createLogger("silent");
  await build({
    root,
    configFile: false,
    customLogger,
    plugins: [failOnBuildWarning()],
    build: { rolldownOptions: { input: join(root, "index.js") } },
  });
  return customLogger.hasWarned;
}

const WARNS = 'eval("1");\n';

test("a warning fails the build of a PR, and the message says what to do", async () => {
  vi.stubEnv("FAIL_ON_BUILD_WARNING", "true");
  await expect(buildModule(WARNS)).rejects.toThrow("The client build printed a warning");
});

test("a build with no warning passes", async () => {
  vi.stubEnv("FAIL_ON_BUILD_WARNING", "true");
  expect(await buildModule("console.log(1);\n")).toBe(false);
});

test("a deploy, which does not set the variable, goes on with a warning", async () => {
  vi.stubEnv("FAIL_ON_BUILD_WARNING", "");
  expect(await buildModule(WARNS)).toBe(true);
});
