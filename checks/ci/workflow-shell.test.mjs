import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";

const WORKFLOWS = join(import.meta.dirname, "../../.github/workflows");

// With no shell named, GitHub runs a step with no `pipefail`: a command that fails in front of a pipe leaves the step green. `shell: bash` turns it on. A job's own `defaults.run` replaces the workflow's.
test.each(readdirSync(WORKFLOWS))("%s runs its steps with `shell: bash`", (file) => {
  const { defaults, jobs } = parse(readFileSync(join(WORKFLOWS, file), "utf8"));
  const levels = { workflow: { defaults }, ...jobs };
  const without = Object.entries(levels)
    .filter(([name, level]) => name === "workflow" || level.defaults?.run)
    .filter(([, level]) => level.defaults?.run?.shell !== "bash")
    .map(([name]) => name);
  expect(without, "add `defaults: run: shell: bash` here").toEqual([]);
});
