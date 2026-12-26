import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";

const root = join(import.meta.dirname, "../..");

// Renovate refuses a task command that no `allowedCommands` pattern matches, so the rule in renovate.json and the list in the workflow must change together.
test("an update of Biome installs it and then writes its format and import order, and Renovate is allowed to run each command", () => {
  const { packageRules } = JSON.parse(readFileSync(join(root, "renovate.json"), "utf8"));
  const { commands } = packageRules.find(({ matchPackageNames }) =>
    matchPackageNames.includes("@biomejs/biome"),
  ).postUpgradeTasks;
  expect(commands.slice(-2)).toEqual([
    "bun install --frozen-lockfile",
    "bunx biome check --write --linter-enabled=false .",
  ]);
  const workflow = parse(readFileSync(join(root, ".github/workflows/renovate.yml"), "utf8"));
  const step = workflow.jobs.renovate.steps.find((s) => s.env?.RENOVATE_ALLOWED_COMMANDS);
  const allowed = JSON.parse(step.env.RENOVATE_ALLOWED_COMMANDS).map((p) => new RegExp(p));
  for (const command of commands) expect(allowed.some((p) => p.test(command))).toBe(true);
});
