import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { recordedContext } from "@tests/helpers/command-context";
import { discoverWithPath, withPath } from "@tests/helpers/fake-package-manager";
import { cleanupFixture, createTempWorkspace } from "@tests/helpers/fixture-helpers";
import { afterEach, describe, expect, it } from "vitest";
import { runMigrate } from "@/migrate";

let dir: string;
afterEach(() => {
  cleanupFixture(dir);
});

function project(files: Record<string, string>): string {
  dir = fs.realpathSync(createTempWorkspace("muxa-migrate-unit"));
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

const json = (value: unknown) => JSON.stringify(value, null, 2);
const packageJson = (scripts: Record<string, string>, extras: Record<string, unknown> = {}) =>
  `${json({ name: "shop", version: "1.0.0", scripts, ...extras })}\n`;
const read = (file = "package.json") => fs.readFileSync(path.join(dir, file), "utf8");

// No global config, so the user's commit signing and hooks stay out of the fixture
const git = (args: string[]) =>
  spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
    cwd: dir,
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  });
const commitPackageJson = () => {
  git(["init", "-q"]);
  git(["add", "package.json"]);
  git(["commit", "-q", "-m", "init"]);
};

/** Runs `muxa migrate` in `cwd` and returns its exit code and lines; `dryRun` is `muxa check` */
async function migrate(
  cwd: string,
  {
    dryRun = false,
    yes = false,
    answers = [] as boolean[],
    interactive = true,
    PATH = process.env.PATH ?? "",
  } = {},
) {
  const context = recordedContext(cwd, { answers, interactive });
  const code = await withPath(PATH, () => runMigrate(context, { dryRun, yes }));
  return { code, lines: context.lines.join("\n") };
}

const scripts = {
  dev: "concurrently -n web,api 'npm run web' 'npm run api'",
  build: "run-s clean compile",
  web: "vite",
};
const converted = "muxa -c 'npm run web' web -c 'npm run api' api";

describe("muxa check", () => {
  it("lists the scripts it converts and skips, and changes nothing", async () => {
    project({
      "package.json": packageJson(scripts),
      ".github/workflows/ci.yml": "steps:\n  - run: npm run dev\n",
    });

    expect(await migrate(dir, { dryRun: true })).toEqual({
      code: 0,
      lines: [
        `log: "dev": "concurrently -n web,api 'npm run web' 'npm run api'"`,
        `log:      → "${converted}"`,
        `log:      Warning: .github/workflows/ci.yml runs "dev" with no terminal, where muxa exits with "Stdin is not a tty".`,
        "log: ",
        `log: "build": "run-s clean compile"`,
        "log:      Skipped: it runs the scripts one after another, and muxa starts every process at the same time.",
      ].join("\n"),
    });
    expect(read()).toBe(packageJson(scripts));
  });

  it("finds the script in a git hook", async () => {
    project({
      "package.json": packageJson(scripts),
      ".husky/pre-push": "npm run dev:web\nbun run dev\n",
    });
    expect((await migrate(dir, { dryRun: true })).lines).toContain(
      `     Warning: .husky/pre-push runs "dev" with no terminal`,
    );
  });

  it("states beside a pattern the scripts it matches now", async () => {
    project({
      "package.json": packageJson({ dev: "run-p dev:*", "dev:web": "vite", "dev:api": "node ." }),
    });
    expect((await migrate(dir, { dryRun: true })).lines).toContain(
      "     dev:* matches dev:web and dev:api now. A matching script added later does not start.",
    );
  });

  it("reads the Packages of the directory it was given, not the current directory", async () => {
    project({
      "package.json": json({
        name: "shop",
        workspaces: ["packages/*"],
        scripts: { dev: "cd packages/web && vite & cd packages/api && node . & wait" },
      }),
      "packages/web/package.json": json({ name: "web" }),
    });
    expect(process.cwd()).not.toBe(dir);

    expect((await migrate(dir, { dryRun: true })).lines).toContain(
      `→ "muxa -w packages/web vite -c 'cd packages/api && node .'"`,
    );
  });

  it("writes the run command of the lockfile's manager, even when it is not in PATH", async () => {
    project({
      "package.json": json({
        name: "shop",
        scripts: { dev: "run-p web api", web: "vite", api: "node ." },
      }),
      "yarn.lock": "",
    });
    expect(discoverWithPath(dir, "/nonexistent").namedManager).toBe("yarn");

    expect((await migrate(dir, { dryRun: true, PATH: "/nonexistent" })).lines).toContain(
      `muxa -c 'yarn run web' web -c 'yarn run api' api`,
    );
  });

  it("writes npm run when nothing names a manager", async () => {
    project({
      "package.json": json({
        name: "shop",
        scripts: { dev: "run-p web api", web: "vite", api: "node ." },
      }),
    });
    expect((await migrate(dir, { dryRun: true })).lines).toContain(
      `muxa -c 'npm run web' web -c 'npm run api' api`,
    );
  });
});

describe("muxa migrate", () => {
  it("says so when no script starts several processes", async () => {
    project({ "package.json": packageJson({ web: "vite" }) });
    expect(await migrate(dir)).toEqual({
      code: 0,
      lines: "log: No script in package.json starts several processes at the same time.",
    });
  });

  it("stops with no package.json", async () => {
    project({});
    await expect(migrate(dir)).rejects.toThrow(`muxa migrate found no package.json in ${dir}`);
  });

  it("replaces every script with --yes, saves a copy, and adds muxa to devDependencies", async () => {
    project({ "package.json": packageJson(scripts) });

    const { code, lines } = await migrate(dir, { yes: true });

    expect(code).toBe(0);
    expect(lines).toContain(
      [
        `log:      → "${converted}"`,
        "log: git does not track package.json, so git cannot restore it.",
        "log: Saved a copy to package.json.bak.",
        `log: Replaced "dev" in package.json.`,
        "log: Would execute: npm install --save-dev @den-ai/muxa",
      ].join("\n"),
    );
    expect(read("package.json.bak")).toBe(packageJson(scripts));
    expect(read()).toBe(packageJson({ ...scripts, dev: converted }));
  });

  it("writes no copy when git holds a clean package.json", async () => {
    project({ "package.json": packageJson(scripts) });
    commitPackageJson();

    const { code, lines } = await migrate(dir, { yes: true });

    expect(code).toBe(0);
    expect(lines).not.toContain("package.json.bak");
    expect(fs.existsSync(path.join(dir, "package.json.bak"))).toBe(false);
  });

  it("saves a copy when package.json has uncommitted changes", async () => {
    project({ "package.json": packageJson(scripts) });
    commitPackageJson();
    fs.appendFileSync(path.join(dir, "package.json"), "\n");

    expect((await migrate(dir, { yes: true })).lines).toContain(
      "log: package.json has uncommitted changes, so git cannot restore it.\nlog: Saved a copy to package.json.bak.",
    );
  });

  it("adds nothing when muxa is in devDependencies, with yarn's command otherwise", async () => {
    project({
      "package.json": packageJson(scripts, { devDependencies: { "@den-ai/muxa": "^1.0.0" } }),
    });
    expect((await migrate(dir, { yes: true })).lines).not.toContain("Would execute");

    cleanupFixture(dir);
    project({ "package.json": packageJson(scripts), "yarn.lock": "" });
    expect((await migrate(dir, { yes: true })).lines).toContain(
      "log: Would execute: yarn add --dev @den-ai/muxa",
    );
  });

  it("asks before each step, replaces on a yes, and keeps the copy and muxa on their defaults", async () => {
    project({ "package.json": packageJson(scripts) });

    const { code, lines } = await migrate(dir, { answers: [false, true, false, true] });

    expect(code).toBe(0);
    expect(lines.split("\n").filter((line) => !line.startsWith("log:     "))).toEqual([
      `log: "dev": "concurrently -n web,api 'npm run web' 'npm run api'"`,
      "ask: Try it now? (Y/n)",
      `ask: Replace "dev" in package.json? (y/N)`,
      "log: git does not track package.json, so git cannot restore it.",
      "ask: Save a copy to package.json.bak first? (Y/n)",
      `log: Replaced "dev" in package.json.`,
      "ask: Add @den-ai/muxa to devDependencies with npm install --save-dev @den-ai/muxa? (Y/n)",
      "log: Would execute: npm install --save-dev @den-ai/muxa",
      "log: ",
      `log: "build": "run-s clean compile"`,
    ]);
    expect(fs.existsSync(path.join(dir, "package.json.bak"))).toBe(false);
    expect(JSON.parse(read()).scripts.dev).toBe(converted);
  });

  it("keeps the script on a no", async () => {
    project({ "package.json": packageJson(scripts) });
    expect((await migrate(dir, { answers: [false, false] })).code).toBe(0);
    expect(read()).toBe(packageJson(scripts));
  });

  it("stops with no terminal and no --yes, after the list", async () => {
    project({ "package.json": packageJson(scripts) });

    const context = recordedContext(dir, { interactive: false });
    await expect(runMigrate(context, { dryRun: false, yes: false })).rejects.toThrow(
      "muxa migrate cannot ask before it replaces a script, because its input is not a terminal. To replace every script with no question, run: muxa migrate --yes",
    );
    expect(context.lines).toContain(`log:      → "${converted}"`);
    expect(read()).toBe(packageJson(scripts));
  });
});
