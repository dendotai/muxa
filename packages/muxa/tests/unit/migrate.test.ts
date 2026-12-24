import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { recordedContext } from "@tests/helpers/command-context";
import { discoverWithPath, withPath } from "@tests/helpers/fake-package-manager";
import { createTempDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { afterEach, describe, expect, it } from "vitest";
import { runMigrate } from "@/migrate";

let dir: string;
afterEach(deleteCreatedDirs);

function project(files: Record<string, string>): string {
  dir = fs.realpathSync(createTempDir("muxa-migrate-unit"));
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
    testMode = true,
    PATH = process.env.PATH ?? "",
  } = {},
) {
  const context = recordedContext(cwd, { answers, interactive, testMode });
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

  it("finds the script in the hooks directory that git is set to, and in no other file there", async () => {
    project({
      "package.json": packageJson(scripts),
      "hooks/pre-commit": "npm run lint\n",
      "hooks/pre-push": "npm run dev\n",
      "hooks/lib/helpers": "npm run dev\n",
    });
    git(["init", "-q"]);
    git(["config", "core.hooksPath", "hooks"]);

    const { lines } = await migrate(dir, { dryRun: true });
    expect(lines.match(/Warning: \S+/g)).toEqual(["Warning: hooks/pre-push"]);
  });

  it("passes over a script that is not text", async () => {
    project({ "package.json": json({ name: "shop", scripts: { ...scripts, port: 3000 } }) });
    const { code, lines } = await migrate(dir, { dryRun: true });
    expect(code).toBe(0);
    expect(lines).not.toContain("port");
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

describe("the replace in package.json", () => {
  it("saves one copy and adds muxa once for several scripts", async () => {
    project({ "package.json": packageJson({ dev: "run-p a b", test: "run-p c d" }) });

    const { lines } = await migrate(dir, { yes: true });

    expect(lines.match(/Saved a copy|Replaced "\w+"|Would execute/g)).toEqual([
      "Saved a copy",
      'Replaced "dev"',
      "Would execute",
      'Replaced "test"',
    ]);
  });

  it.each([
    ["the indent of the file", "\t"],
    ["two spaces when the file is one line", ""],
  ])(
    "writes the file again, with %s, when it spells the script with escapes",
    async (_, indent) => {
      const text = JSON.stringify({ name: "shop", scripts: { dev: "a & b & wait" } }, null, indent);
      project({ "package.json": text.replaceAll("&", "\\u0026") });

      await migrate(dir, { yes: true });

      const migrated = { name: "shop", scripts: { dev: "muxa a b" } };
      expect(read()).toBe(`${JSON.stringify(migrated, null, indent || "  ")}\n`);
    },
  );
});

describe("the step that adds muxa to devDependencies", () => {
  /** A PATH with one program, `manager`, which prints `version`, keeps its arguments in `added`, and exits with `code` */
  function pathWith(manager: string, { version = "1.0.0", code = 0 } = {}) {
    const bin = createTempDir("muxa-fake-bin");
    const script = `#!/bin/sh\nif [ "$1" = --version ]; then echo ${version}; exit; fi\necho "$*" > '${path.join(bin, "added")}'\nexit ${code}\n`;
    fs.writeFileSync(path.join(bin, manager), script, { mode: 0o755 });
    return { PATH: bin, added: () => fs.readFileSync(path.join(bin, "added"), "utf8").trim() };
  }
  const addLine = (lines: string) => /Would execute: (.*)/.exec(lines)?.[1];

  it.each([
    ["1.22.22", { workspaces: ["packages/*"] }, "yarn add --dev -W @den-ai/muxa"],
    ["1.22.22", {}, "yarn add --dev @den-ai/muxa"],
    ["4.9.1", { workspaces: ["packages/*"] }, "yarn add --dev @den-ai/muxa"],
  ])("gives yarn %s the flag it needs with %j", async (version, extras, command) => {
    project({ "package.json": packageJson(scripts, extras), "yarn.lock": "" });
    const { PATH } = pathWith("yarn", { version });
    expect(addLine((await migrate(dir, { yes: true, PATH })).lines)).toBe(command);
  });

  it("names yarn's command also where yarn is not installed", async () => {
    project({ "package.json": packageJson(scripts), "yarn.lock": "" });
    const { lines } = await migrate(dir, { yes: true, PATH: "/nonexistent" });
    expect(addLine(lines)).toBe("yarn add --dev @den-ai/muxa");
  });

  it.each([
    [{ "pnpm-lock.yaml": "" }, "pnpm add --save-dev @den-ai/muxa"],
    [
      { "pnpm-lock.yaml": "", "pnpm-workspace.yaml": "packages: []\n" },
      "pnpm add --save-dev -w @den-ai/muxa",
    ],
    [{ "bun.lock": "" }, "bun add --dev @den-ai/muxa"],
    [{ "deno.lock": "" }, "deno add --dev npm:@den-ai/muxa"],
  ])("with %j, is %s", async (files, command) => {
    project({ "package.json": packageJson(scripts), ...files });
    expect(addLine((await migrate(dir, { yes: true })).lines)).toBe(command);
  });

  it("runs the package manager, and prints nothing when it succeeds", async () => {
    project({ "package.json": packageJson(scripts) });
    const { PATH, added } = pathWith("npm");
    const { code, lines } = await migrate(dir, { yes: true, testMode: false, PATH });
    expect(added()).toBe("install --save-dev @den-ai/muxa");
    expect(code).toBe(0);
    expect(lines).not.toContain("Warning");
  });

  it("warns that the new script fails when the package manager does", async () => {
    project({ "package.json": packageJson(scripts) });
    const { PATH } = pathWith("npm", { code: 1 });
    expect((await migrate(dir, { yes: true, testMode: false, PATH })).lines).toContain(
      'error: Warning: npm install --save-dev @den-ai/muxa failed, so the new script fails with "muxa: command not found" until muxa is added.',
    );
  });

  it("prints the command to run later on a no", async () => {
    project({ "package.json": packageJson(scripts) });
    // The try, the replace, the copy, and the add
    const { code, lines } = await migrate(dir, { answers: [false, true, true, false] });
    expect(code).toBe(0);
    expect(lines).toContain(
      "log: The new script needs muxa. To add it later, run: npm install --save-dev @den-ai/muxa",
    );
    expect(lines).not.toContain("Would execute");
  });
});
