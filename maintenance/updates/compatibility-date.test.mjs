import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse as parseYaml } from "yaml";

// A bun.lock in the text format bun writes: JSONC with trailing commas, each package as `[id, registry, info, integrity]`.
function lock(packages) {
  const lines = Object.entries(packages).map(
    ([key, id]) => `    "${key}": ["${id}", "", {}, "sha512-x"],\n`,
  );
  return `{\n  "lockfileVersion": 1,\n  "packages": {\n${lines.join("")}  },\n}\n`;
}

const wrangler = (date) =>
  `{\n  "name": "acme-com",\n  // the runtime date\n  "compatibility_date": "${date}",\n  "compatibility_flags": ["nodejs_compat"],\n}\n`;

const CONFIG = "apps/docs/wrangler.jsonc";

function run({ packages, config, path = CONFIG, args = [path] }) {
  const dir = mkdtempSync(join(tmpdir(), "compatibility-date-test-"));
  try {
    writeFileSync(join(dir, "bun.lock"), lock(packages));
    mkdirSync(join(dir, dirname(path)), { recursive: true });
    writeFileSync(join(dir, path), config);
    const result = spawnSync(
      process.execPath,
      [join(import.meta.dirname, "compatibility-date.mjs"), ...args],
      {
        cwd: dir,
        encoding: "utf8",
      },
    );
    const written = readFileSync(join(dir, path), "utf8");
    return { status: result.status, output: result.stdout + result.stderr, written };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

describe("compatibility-date", () => {
  test("writes the date of the installed workerd into wrangler.jsonc and changes nothing else", () => {
    const result = run({
      packages: { workerd: "workerd@1.20260625.1", wrangler: "wrangler@4.40.0" },
      config: wrangler("2026-05-01"),
    });
    expect(result.status).toBe(0);
    expect(result.written).toBe(wrangler("2026-06-25"));
  });

  test("writes the date into a cloudflare.config.ts, and not into a comment there", () => {
    const config = (date) =>
      `export default {\n  worker: {\n    // compatibilityDate: "2020-01-01" is the first date a Worker can take\n    compatibilityDate: "${date}",\n  },\n};\n`;
    const result = run({
      packages: { workerd: "workerd@1.20260625.1" },
      path: "apps/docs/cloudflare.config.ts",
      config: config("2026-05-01"),
    });
    expect(result.status).toBe(0);
    expect(result.written).toBe(config("2026-06-25"));
  });

  test("fails, showing its usage, with no config file named", () => {
    const result = run({
      packages: { workerd: "workerd@1.20260625.1" },
      config: wrangler("2026-05-01"),
      args: [],
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain("<config file>");
  });

  test("reads workerd when bun.lock holds it only as a nested copy", () => {
    const result = run({
      packages: { "miniflare/workerd": "workerd@1.20260625.1" },
      config: wrangler("2026-05-01"),
    });
    expect(result.status).toBe(0);
    expect(result.written).toBe(wrangler("2026-06-25"));
  });

  test("leaves the file as it is when the date already matches, so a second run in the same PR is a no-op", () => {
    const result = run({
      packages: { workerd: "workerd@1.20260625.1" },
      config: wrangler("2026-06-25"),
    });
    expect(result).toEqual({ status: 0, output: "", written: wrangler("2026-06-25") });
  });

  test("fails, naming both versions, when bun.lock resolves two workerd versions", () => {
    const result = run({
      packages: { workerd: "workerd@1.20260625.1", "miniflare/workerd": "workerd@1.20260430.1" },
      config: wrangler("2026-05-01"),
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain("1.20260625.1");
    expect(result.output).toContain("1.20260430.1");
    expect(result.written).toBe(wrangler("2026-05-01"));
  });

  test("fails when bun.lock resolves no workerd", () => {
    const result = run({
      packages: { wrangler: "wrangler@4.40.0" },
      config: wrangler("2026-05-01"),
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain("workerd");
  });

  test("fails, and keeps the date, when workerd's version holds no date", () => {
    const result = run({ packages: { workerd: "workerd@2.0.0" }, config: wrangler("2026-05-01") });
    expect(result.status).toBe(1);
    expect(result.output).toContain("workerd 2.0.0 is not in the form 1.YYYYMMDD.N");
    expect(result.written).toBe(wrangler("2026-05-01"));
  });

  test("fails when wrangler.jsonc has no compatibility_date line to rewrite", () => {
    const config = `{\n  "name": "acme-com",\n}\n`;
    const result = run({ packages: { workerd: "workerd@1.20260625.1" }, config });
    expect(result.status).toBe(1);
    expect(result.output).toContain("compatibility_date");
    expect(result.written).toBe(config);
  });
});

// Renovate refuses a task command that no `allowedCommands` pattern matches, so the rule in renovate.json and the list in the workflow must change together.
test("renovate.json runs the script on a config file that exists, on every update of wrangler and @cloudflare/vite-plugin, and the renovate workflow allows the command", () => {
  const root = join(import.meta.dirname, "../..");
  const { packageRules } = JSON.parse(readFileSync(join(root, "renovate.json"), "utf8"));
  const script = "bun maintenance/updates/compatibility-date.mjs ";
  const rule = packageRules.find((r) =>
    r.postUpgradeTasks?.commands?.some((command) => command.startsWith(script)),
  );
  expect(rule.matchPackageNames).toEqual(["wrangler", "@cloudflare/vite-plugin"]);
  expect(rule.matchUpdateTypes).toBeUndefined();
  for (const command of rule.postUpgradeTasks.commands.filter((c) => c.startsWith(script)))
    expect(existsSync(join(root, command.slice(script.length)))).toBe(true);
  const workflow = parseYaml(readFileSync(join(root, ".github/workflows/renovate.yml"), "utf8"));
  const step = workflow.jobs.renovate.steps.find((s) => s.env?.RENOVATE_ALLOWED_COMMANDS);
  const allowed = JSON.parse(step.env.RENOVATE_ALLOWED_COMMANDS).map((p) => new RegExp(p));
  for (const command of rule.postUpgradeTasks.commands)
    expect(allowed.some((p) => p.test(command))).toBe(true);
});
