import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse as parseYaml } from "yaml";

const ROOT = join(import.meta.dirname, "../..");
const readPackage = (dir) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
const ROOT_PACKAGE = readPackage(ROOT);

// Every workspace glob in the root `package.json` is `<directory>/*`.
const WORKSPACES = ROOT_PACKAGE.workspaces
  .map((glob) => join(ROOT, glob.replace(/\/\*$/, "")))
  .flatMap((parent) => readdirSync(parent).map((name) => join(parent, name)))
  .filter((dir) => existsSync(join(dir, "package.json")))
  .map((dir) => ({ dir: basename(dir), ...readPackage(dir) }));

const WORKFLOWS = join(ROOT, ".github/workflows");
const workflow = (file) => parseYaml(readFileSync(join(WORKFLOWS, file), "utf8"));
const WORKFLOW_FILES = readdirSync(WORKFLOWS).filter((file) => /\.ya?ml$/.test(file));
// One line per command, as `<directory of the step's working-directory>: <command>`; a step at the root has no directory.
const commands = (job) =>
  (job?.steps ?? []).flatMap((step) =>
    (step.run ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((command) => `${basename(step["working-directory"] ?? "")}: ${command}`),
  );
const allCommands = (file) => Object.values(workflow(file).jobs).flatMap(commands);
const runs = (lines, line) =>
  lines.some((command) => command === line || command.startsWith(`${line} `));

test("a job of test.yml runs the root `test` script, which runs every Vitest project", () => {
  expect(runs(allCommands("test.yml"), ": bun run test")).toBe(true);
});

// The root `test` script does not run the e2e suites, so a suite with no job of its own never runs in CI. A suite is an `e2e` script that does more than call other `e2e` scripts.
describe("e2e jobs", () => {
  for (const workspace of WORKSPACES) {
    const suites = Object.entries(workspace.scripts ?? {}).filter(
      ([script, command]) =>
        /^e2e(:|$)/.test(script) &&
        !command.split("&&").every((part) => /^bun run e2e\S*$/.test(part.trim())),
    );
    for (const [script] of suites) {
      test(`a job runs \`${script}\` of ${workspace.name}`, () => {
        expect(runs(allCommands("e2e.yml"), `${workspace.dir}: bun run ${script}`)).toBe(true);
      });
    }
  }
});

test("each `bun run` step names a script that exists", () => {
  const wrong = WORKFLOW_FILES.flatMap((file) =>
    allCommands(file)
      .filter((line) => {
        const [, dir, script] = line.match(/^(\S*): bun run ([^\s-]\S*)/) ?? [];
        if (!script) return false;
        const scripts = dir
          ? WORKSPACES.find((workspace) => workspace.dir === dir)?.scripts
          : ROOT_PACKAGE.scripts;
        return !scripts?.[script];
      })
      .map((line) => `${file}: ${line}`),
  );
  expect(wrong).toEqual([]);
});

// A job with no limit runs for GitHub's six hours when a step hangs.
describe("time limits", () => {
  for (const file of WORKFLOW_FILES) {
    for (const [name, job] of Object.entries(workflow(file).jobs)) {
      test(`\`${name}\` in ${file} has \`timeout-minutes\``, () => {
        expect(job["timeout-minutes"]).toBeTypeOf("number");
      });
    }
  }
});

// A path filter belongs to a whole workflow. `commitlint` reads a PR's commits, not its files, `lint` checks Markdown too, the tests read the docs, and `release-blockers` holds back a release of docs alone too, so a PR that changes only docs still gets these jobs.
for (const job of ["commitlint", "lint", "test", "release-blockers"]) {
  test(`the workflow of \`${job}\` has no path filter`, () => {
    const triggers = WORKFLOW_FILES.map(workflow)
      .filter(({ jobs }) => jobs[job])
      .flatMap(({ on }) => Object.values(on));
    expect(triggers.length).toBeGreaterThan(0);
    const filters = triggers.flatMap((trigger) =>
      Object.keys(trigger ?? {}).filter((key) => key.startsWith("paths")),
    );
    expect(filters).toEqual([]);
  });
}
