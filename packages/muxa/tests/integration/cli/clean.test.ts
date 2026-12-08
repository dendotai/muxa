import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  cleanupFixture,
  createRootPackageWorkspace,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { runMuxa } from "@tests/helpers/muxa-runner";
import { quit, runInTerminal } from "@tests/helpers/terminal-runner";
import { afterEach, describe, expect, it } from "vitest";
import { dekitBinaryPath } from "@/dekit";

let toDelete: string[] = [];
afterEach(() => {
  toDelete.forEach(cleanupFixture);
  toDelete = [];
});

const track = (dir: string) => {
  toDelete.push(dir);
  return fs.realpathSync(dir);
};

const listFile = (state: string) => path.join(state, "muxa", "log-directories");

/** A project with log files in `.muxa/logs`, listed in the log directory list of `state` */
function projectWithLogs(state: string, files: Record<string, string>) {
  const cwd = track(createRootPackageWorkspace({ muxa: { processListTitle: "dev" } }));
  const logDir = path.join(cwd, ".muxa", "logs");
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(path.join(cwd, ".muxa", ".gitignore"), "*\n");
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(logDir, name), content);
  }
  fs.mkdirSync(path.dirname(listFile(state)), { recursive: true });
  fs.appendFileSync(listFile(state), `${logDir}\n`);
  return { cwd, logDir };
}

const clean = (state: string, args: string[] = []) =>
  runMuxa(["clean", ...args], { env: { XDG_STATE_HOME: state } });

describe("muxa clean", () => {
  it("deletes nothing and exits 1 with no terminal on its input and no -y", async () => {
    const state = track(createTempWorkspace());
    const { logDir } = projectWithLogs(state, { "web.log": "hi" });

    const result = await clean(state);

    expect(result.code).toBe(1);
    expect(result.stdout).toBe(`2 B  ${logDir}\n`);
    expect(result.stderr).toBe(
      "Error: muxa clean cannot ask before it deletes, because its input is not a terminal. To delete with no question, run: muxa clean -y\n",
    );
    expect(fs.readdirSync(logDir)).toEqual(["web.log"]);
  });

  it("empties the log files of a muxa that runs, and keeps the copy that muxad rotates", async () => {
    const state = track(createTempWorkspace());
    const { cwd, logDir } = projectWithLogs(state, {
      "web.log": "hi",
      "web.log.1": "old",
      "web.log.1.tmp": "copy",
    });
    const root = path.join(cwd, ".muxa", "runners", "dev");
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(
      path.join(root, "dekit.yaml"),
      JSON.stringify({ tasks: { web: { label: "web", cmd: "sleep 30", cwd, autostart: true } } }),
    );
    spawnSync(dekitBinaryPath(), ["-C", root, "up"]);

    const result = await clean(state, ["-y"]);

    expect(result.code).toBe(0);
    expect(fs.readdirSync(logDir).sort()).toEqual(["web.log", "web.log.1.tmp"]);
    expect(fs.statSync(path.join(logDir, "web.log")).size).toBe(0);
  });

  it("deletes after y at the question, and keeps the files after Enter", async () => {
    const state = track(createTempWorkspace());
    const { logDir } = projectWithLogs(state, { "web.log": "hi" });
    const env = { XDG_STATE_HOME: state, MUXA_TEST_MODE: "true" };

    const kept = runInTerminal(["clean"], { cwd: logDir, env });
    await kept.waitFor(/Delete 2 B of log files\? \(y\/N\) /);
    kept.type("\r");
    expect(await kept.exited()).toBe(1);
    expect(fs.readdirSync(logDir)).toEqual(["web.log"]);

    const deleted = runInTerminal(["clean"], { cwd: logDir, env });
    await deleted.waitFor(/\(y\/N\) /);
    deleted.type("y");
    expect(await deleted.exited()).toBe(0);
    expect(fs.readdirSync(logDir)).toEqual([]);
  });
});

describe("the log directory list", () => {
  it("gets the log directory at each start, once", async () => {
    const state = track(createTempWorkspace());
    const cwd = track(createRootPackageWorkspace({ muxa: { processListTitle: "dev" } }));
    for (let start = 0; start < 2; start++) {
      const run = runInTerminal(["-c", "echo hello-from-web", "web"], {
        cwd,
        env: { XDG_STATE_HOME: state },
      });
      await run.waitFor(/hello-from-web/);
      expect(await quit(run)).toBe(0);
    }
    expect(fs.readFileSync(listFile(state), "utf8")).toBe(`${cwd}/.muxa/logs\n`);
  });

  it("does not stop a start that cannot write it", async () => {
    const state = track(createTempWorkspace());
    // A file where the list's directory would be
    fs.writeFileSync(path.join(state, "muxa"), "");
    const cwd = track(createRootPackageWorkspace({ muxa: { processListTitle: "dev" } }));
    const run = runInTerminal(["-c", "echo hello-from-web", "web"], {
      cwd,
      env: { XDG_STATE_HOME: state },
    });
    await run.waitFor(/hello-from-web/);
    expect(await quit(run)).toBe(0);
  });
});
