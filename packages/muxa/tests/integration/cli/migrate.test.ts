import { afterEach, describe, expect, it } from "bun:test";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { cleanupFixture, createTempWorkspace } from "@tests/helpers/fixture-helpers";
import { runMuxa } from "@tests/helpers/muxa-runner";
import { runInTerminal } from "@tests/helpers/terminal-runner";

let toDelete: string[] = [];
afterEach(() => {
  toDelete.forEach(cleanupFixture);
  toDelete = [];
});

const packageJson = (scripts: Record<string, string>, extras: Record<string, unknown> = {}) =>
  `${JSON.stringify({ name: "shop", version: "1.0.0", scripts, ...extras }, null, 2)}\n`;

/** A project with `files` written into it, `package.json` included */
function project(files: Record<string, string>): string {
  const dir = fs.realpathSync(createTempWorkspace("muxa-migrate"));
  toDelete.push(dir);
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

const read = (dir: string, file = "package.json") => fs.readFileSync(path.join(dir, file), "utf8");

// No global config, so the user's commit signing and hooks stay out of the fixture
const git = (dir: string, args: string[]) =>
  spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
    cwd: dir,
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  });

const scripts = {
  dev: "concurrently -n web,api 'npm run web' 'npm run api'",
  build: "run-s clean compile",
  web: "vite",
};

describe("muxa migrate", () => {
  it("lists with check the scripts it converts and skips, and changes nothing", async () => {
    const dir = project({
      "package.json": packageJson(scripts),
      ".github/workflows/ci.yml": "steps:\n  - run: npm run dev\n",
    });

    const result = await runMuxa(["check"], { cwd: dir });

    expect(result).toMatchObject({ code: 0, stderr: "" });
    expect(result.stdout).toBe(
      [
        `"dev": "concurrently -n web,api 'npm run web' 'npm run api'"`,
        `     → "muxa -c 'npm run web' web -c 'npm run api' api"`,
        `     Warning: .github/workflows/ci.yml runs "dev" with no terminal, where muxa exits with "Stdin is not a tty".`,
        "",
        `"build": "run-s clean compile"`,
        "     Skipped: it runs the scripts one after another, and muxa starts every process at the same time.",
        "",
      ].join("\n"),
    );
    expect(read(dir)).toBe(packageJson(scripts));
  });

  it("finds the script in a git hook", async () => {
    const dir = project({
      "package.json": packageJson(scripts),
      ".husky/pre-push": "npm run dev:web\nbun run dev\n",
    });
    const result = await runMuxa(["check"], { cwd: dir });
    expect(result.stdout).toContain(`     Warning: .husky/pre-push runs "dev" with no terminal`);
  });

  it("lists the same with --dry-run", async () => {
    const dir = project({ "package.json": packageJson(scripts) });
    const check = await runMuxa(["check"], { cwd: dir });
    const dryRun = await runMuxa(["migrate", "--dry-run"], { cwd: dir });
    expect(dryRun).toEqual(check);
  });

  it("states beside a pattern the scripts it matches now", async () => {
    const dir = project({
      "package.json": packageJson({ dev: "run-p dev:*", "dev:web": "vite", "dev:api": "node ." }),
    });
    const result = await runMuxa(["check"], { cwd: dir });
    expect(result.stdout).toContain(
      "     dev:* matches dev:web and dev:api now. A matching script added later does not start.\n",
    );
  });

  it("says so when no script starts several processes", async () => {
    const dir = project({ "package.json": packageJson({ web: "vite" }) });
    const result = await runMuxa(["migrate"], { cwd: dir });
    expect(result).toMatchObject({
      code: 0,
      stdout: "No script in package.json starts several processes at the same time.\n",
    });
  });

  it("stops with no package.json", async () => {
    const dir = project({});
    const result = await runMuxa(["migrate"], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toBe(`Error: muxa migrate found no package.json in ${dir}\n`);
  });

  it("replaces every script with --yes, saves a copy, and adds muxa to devDependencies", async () => {
    const dir = project({ "package.json": packageJson(scripts) });

    const result = await runMuxa(["migrate", "--yes"], { cwd: dir });

    expect(result).toMatchObject({ code: 0, stderr: "" });
    expect(result.stdout).toContain(
      [
        `     → "muxa -c 'npm run web' web -c 'npm run api' api"`,
        "git does not track package.json, so git cannot restore it.",
        "Saved a copy to package.json.bak.",
        `Replaced "dev" in package.json.`,
        "Would execute: npm install --save-dev @den-ai/muxa",
        "",
      ].join("\n"),
    );
    expect(read(dir, "package.json.bak")).toBe(packageJson(scripts));
    expect(read(dir)).toBe(
      packageJson({ ...scripts, dev: "muxa -c 'npm run web' web -c 'npm run api' api" }),
    );
  });

  it("writes no copy when git holds a clean package.json", async () => {
    const dir = project({ "package.json": packageJson(scripts) });
    git(dir, ["init", "-q"]);
    git(dir, ["add", "package.json"]);
    git(dir, ["commit", "-q", "-m", "init"]);

    const result = await runMuxa(["migrate", "-y"], { cwd: dir });

    expect(result.code).toBe(0);
    expect(result.stdout).not.toContain("package.json.bak");
    expect(fs.existsSync(path.join(dir, "package.json.bak"))).toBe(false);
  });

  it("saves a copy when package.json has uncommitted changes", async () => {
    const dir = project({ "package.json": packageJson(scripts) });
    git(dir, ["init", "-q"]);
    git(dir, ["add", "package.json"]);
    git(dir, ["commit", "-q", "-m", "init"]);
    fs.appendFileSync(path.join(dir, "package.json"), "\n");

    const result = await runMuxa(["migrate", "-y"], { cwd: dir });

    expect(result.stdout).toContain(
      "package.json has uncommitted changes, so git cannot restore it.\nSaved a copy to package.json.bak.\n",
    );
  });

  it("adds nothing when muxa is in devDependencies, with yarn's command otherwise", async () => {
    const withMuxa = project({
      "package.json": packageJson(scripts, { devDependencies: { "@den-ai/muxa": "^1.0.0" } }),
    });
    expect((await runMuxa(["migrate", "-y"], { cwd: withMuxa })).stdout).not.toContain(
      "Would execute",
    );

    const yarn = project({ "package.json": packageJson(scripts), "yarn.lock": "" });
    expect((await runMuxa(["migrate", "-y"], { cwd: yarn })).stdout).toContain(
      "Would execute: yarn add --dev @den-ai/muxa\n",
    );
  });

  it("stops with no terminal and no --yes, after the list", async () => {
    const dir = project({ "package.json": packageJson(scripts) });
    const result = await runMuxa(["migrate"], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stdout).toContain(`     → "muxa -c 'npm run web' web -c 'npm run api' api"`);
    expect(result.stderr).toBe(
      "Error: muxa migrate cannot ask before it replaces a script, because its input is not a terminal. To replace every script with no question, run: muxa migrate --yes\n",
    );
    expect(read(dir)).toBe(packageJson(scripts));
  });

  it("runs the muxa command on a yes to the try, and replaces the script on a yes", async () => {
    const dir = project({ "package.json": packageJson(scripts) });
    // In test mode the muxa that the try starts prints its dekit.yaml and exits
    const run = runInTerminal(["migrate"], { cwd: dir, env: { MUXA_TEST_MODE: "true" } });

    await run.waitFor(/Try it now\? \(Y\/n\): $/);
    run.type("y");
    await run.waitFor(/Replace "dev" in package\.json\? \(y\/N\): $/);
    expect(run.output()).toContain(`"label": "web"`);
    expect(run.output()).toContain(`"cmd": "npm run api"`);
    run.type("y");
    await run.waitFor(/Save a copy to package\.json\.bak first\? \(Y\/n\): $/);
    run.type("n");
    await run.waitFor(new RegExp("Add @den-ai/muxa to devDependencies with .*\\? \\(Y/n\\): $"));
    run.type("\r");

    expect(await run.exited()).toBe(0);
    expect(run.output()).toContain("Would execute: npm install --save-dev @den-ai/muxa");
    expect(fs.existsSync(path.join(dir, "package.json.bak"))).toBe(false);
    expect(JSON.parse(read(dir)).scripts.dev).toBe(
      "muxa -c 'npm run web' web -c 'npm run api' api",
    );
  });

  it("opens muxa's screen for the try, and asks to replace after the user quits", async () => {
    const dir = project({
      "package.json": packageJson({ dev: "concurrently 'echo $((6*7)); sleep 30' 'sleep 31'" }),
    });
    const run = runInTerminal(["migrate"], { cwd: dir });

    await run.waitFor(/Try it now\? \(Y\/n\): $/);
    run.type("y");
    await run.waitFor(/42/, 10000);
    run.type("q");
    await run.waitFor(/Save and quit/);
    run.type("x");
    await run.waitFor(/Replace "dev" in package\.json\? \(y\/N\): $/);
    run.type("n");

    expect(await run.exited()).toBe(0);
  }, 20000);

  it("keeps the script on a no", async () => {
    const dir = project({ "package.json": packageJson(scripts) });
    const run = runInTerminal(["migrate"], { cwd: dir, env: { MUXA_TEST_MODE: "true" } });

    await run.waitFor(/Try it now\? \(Y\/n\): $/);
    run.type("n");
    await run.waitFor(/Replace "dev" in package\.json\? \(y\/N\): $/);
    run.type("\r");

    expect(await run.exited()).toBe(0);
    expect(read(dir)).toBe(packageJson(scripts));
  });
});
