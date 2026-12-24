import * as fs from "node:fs";
import * as path from "node:path";
import { cleanupFixture, createTempWorkspace } from "@tests/helpers/fixture-helpers";
import { runMuxa } from "@tests/helpers/muxa-runner";
import { runInTerminal } from "@tests/helpers/terminal-runner";
import { afterEach, describe, expect, it } from "vitest";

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

const scripts = {
  dev: "concurrently -n web,api 'npm run web' 'npm run api'",
  build: "run-s clean compile",
  web: "vite",
};

describe("muxa migrate", () => {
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
    const run = runInTerminal(["migrate"], { cwd: dir, env: { MUXA_TEST_MODE: "1" } });

    await run.waitFor(/Try it now\? \(Y\/n\) $/);
    run.type("y");
    await run.waitFor(/Replace "dev" in package\.json\? \(y\/N\) $/);
    expect(run.output()).toContain(`"label": "web"`);
    expect(run.output()).toContain(`"cmd": "npm run api"`);
    run.type("y");
    await run.waitFor(/Save a copy to package\.json\.bak first\? \(Y\/n\) $/);
    run.type("n");
    await run.waitFor(/Add @den-ai\/muxa to devDependencies with .*\? \(Y\/n\) $/);
    run.type("\r");

    expect(await run.exited()).toBe(0);
    expect(run.output()).toContain("Would execute: npm install --save-dev @den-ai/muxa");
    expect(fs.existsSync(path.join(dir, "package.json.bak"))).toBe(false);
    expect(JSON.parse(read(dir)).scripts.dev).toBe(
      "muxa -c 'npm run web' web -c 'npm run api' api",
    );
  });

  it("tries a script behind cross-env with its variables, as the package manager runs it", async () => {
    const dir = project({
      "package.json": packageJson({
        dev: "cross-env MUXA_RUNNING= concurrently 'npm run web' api",
      }),
      "node_modules/.bin/cross-env": '#!/bin/sh\nexport "$1"\nshift\nexec "$@"\n',
    });
    fs.chmodSync(path.join(dir, "node_modules/.bin/cross-env"), 0o755);
    // A set MUXA_RUNNING stops a start, so the try passes only when it gets the script's variable
    const run = runInTerminal(["migrate"], {
      cwd: dir,
      env: { MUXA_TEST_MODE: "1", MUXA_RUNNING: "1" },
    });

    await run.waitFor(/Try it now\? \(Y\/n\) $/);
    run.type("y");
    await run.waitFor(/Replace "dev" in package\.json\? \(y\/N\) $/);
    run.type("n");

    expect(await run.exited()).toBe(0);
    expect([...run.output().matchAll(/"label": "(.*)"/g)].map(([, label]) => label)).toEqual([
      "npm run web",
      "api",
    ]);
  });

  it("opens muxa's screen for the try, and asks to replace after the user quits", async () => {
    const dir = project({
      "package.json": packageJson({ dev: "concurrently 'echo $((6*7)); sleep 30' 'sleep 31'" }),
    });
    const run = runInTerminal(["migrate"], { cwd: dir });

    await run.waitFor(/Try it now\? \(Y\/n\) $/);
    run.type("y");
    await run.waitFor(/42/, 10000);
    run.type("q");
    await run.waitFor(/Save and quit/);
    run.type("x");
    await run.waitFor(/Replace "dev" in package\.json\? \(y\/N\) $/);
    run.type("n");

    expect(await run.exited()).toBe(0);
  }, 20000);
});
