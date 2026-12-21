import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse as parseYaml } from "yaml";
import { blockedPackages, releaseAgeSeconds } from "./update-intermediate-packages.mjs";

const root = join(import.meta.dirname, "../..");

// `allListedPackages` parses bun.lock with a Bun API, and Vitest runs on Node, so it runs in a Bun process.
function allListedPackages(lockText) {
  const code = `import { allListedPackages } from "./update-intermediate-packages.mjs";
console.log(JSON.stringify(allListedPackages(await Bun.stdin.text())));`;
  const run = spawnSync("bun", ["-e", code], {
    cwd: import.meta.dirname,
    input: lockText,
    encoding: "utf8",
  });
  if (run.status !== 0) throw new Error(run.stderr);
  return JSON.parse(run.stdout);
}

describe("update-intermediate-packages", () => {
  test("runs first in every Renovate rule with tasks, and Renovate is allowed to run it", () => {
    const { packageRules } = JSON.parse(readFileSync(join(root, "renovate.json"), "utf8"));
    const withTasks = packageRules.filter((r) => r.postUpgradeTasks);
    expect(withTasks[0].matchPackageNames).toEqual(["*"]);
    const workflow = parseYaml(readFileSync(join(root, ".github/workflows/renovate.yml"), "utf8"));
    const step = workflow.jobs.renovate.steps.find((s) => s.env?.RENOVATE_ALLOWED_COMMANDS);
    const allowed = JSON.parse(step.env.RENOVATE_ALLOWED_COMMANDS).map((p) => new RegExp(p));
    for (const { postUpgradeTasks } of withTasks) {
      const [first] = postUpgradeTasks.commands;
      expect(first).toBe("bun maintenance/updates/update-intermediate-packages.mjs");
      expect(allowed.some((p) => p.test(first))).toBe(true);
    }
  });

  test("reads Renovate's wait in seconds", () => {
    expect(releaseAgeSeconds("5 days")).toBe(432_000);
    expect(releaseAgeSeconds("1 week")).toBe(604_800);
    expect(releaseAgeSeconds("3 hours")).toBe(10_800);
    expect(() => releaseAgeSeconds("soon")).toThrow("minimumReleaseAge");
  });

  test("names each package a workspace lists, once", () => {
    const lock = `{
      "lockfileVersion": 1,
      "workspaces": {
        "": { "name": "root", "devDependencies": { "lucide-react": "1.84.0", "@den-ai/muxa": "1.0.0" } },
        "apps/web": { "name": "web", "dependencies": { "lucide-react": "1.84.0" }, "peerDependencies": { "react": "*" } },
      },
      "packages": { "shell-quote": ["shell-quote@1.9.0", "", {}, ""] },
    }`;
    expect(allListedPackages(lock)).toEqual(["@den-ai/muxa", "lucide-react", "react"]);
  });

  test("names each package the wait blocked, so a listed package that needs a newer one still installs", () => {
    const output = `Resolved, downloaded and extracted [439]
error: No version matching "^0.161.0" found for specifier "@oxc-project/types" (blocked by minimum-release-age: 432000 seconds)
error: @oxc-project/types@^0.161.0 failed to resolve
error: No version matching "1.2.0" found for specifier "tar" (blocked by minimum-release-age: 432000 seconds)
error: lucide-react@1.84.0 failed to resolve`;
    expect(blockedPackages(output)).toEqual(["@oxc-project/types", "tar"]);
    expect(blockedPackages("error: GET https://registry.npmjs.org/x - 404")).toEqual([]);
  });
});
