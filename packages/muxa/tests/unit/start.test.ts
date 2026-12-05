import * as fs from "node:fs";
import * as path from "node:path";
import {
  cleanupFixture,
  createRootPackageWorkspace,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import {
  lsJson,
  type ScriptedDekit,
  scriptedDekit,
  statusJson,
} from "@tests/helpers/scripted-dekit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { parseArguments } from "@/parser";
import { runStart } from "@/start";

let created: string[] = [];
let stateHome: string | undefined;
beforeEach(() => {
  stateHome = process.env.XDG_STATE_HOME;
  // The start adds its Log folder to the log folder list in the user's state folder
  const state = createTempWorkspace("muxa-state");
  created.push(state);
  process.env.XDG_STATE_HOME = state;
});
afterEach(() => {
  if (stateHome === undefined) delete process.env.XDG_STATE_HOME;
  else process.env.XDG_STATE_HOME = stateHome;
  created.forEach(cleanupFixture);
  created = [];
});

/** A project folder named `root` in its package.json, with the runner root of that title */
const projectFolder = () => {
  const cwd = createRootPackageWorkspace();
  created.push(cwd);
  const root = path.join(cwd, ".muxa", "root");
  fs.mkdirSync(root, { recursive: true });
  return { cwd, root };
};

/** Runs a start with `args`; each printed line and question goes to `lines` in order */
const start = async (
  cwd: string,
  args: string[],
  dekit: ScriptedDekit,
  answers: boolean[] = [],
) => {
  const lines: string[] = [];
  const code = await runStart(parseArguments(args), {
    cwd,
    ask: async (question) => {
      lines.push(`ask: ${question}`);
      const answer = answers.shift();
      if (answer === undefined) throw new Error(`No answer for: ${question}`);
      return answer;
    },
    output: {
      log: (message) => lines.push(`log: ${message}`),
      error: (message) => lines.push(`error: ${message}`),
    },
    interactive: true,
    testMode: false,
    forceColor: undefined,
    skipLogsLineQuestion: true,
    dekit,
  });
  return { code, lines };
};

const writtenConfig = (dekit: ScriptedDekit, root: string) =>
  parseYaml(dekit.written.get(path.join(root, "dekit.yaml")) ?? "");

describe("a second start", () => {
  /** A runner that runs `web` as `echo 1` */
  const runningWeb = (cwd: string, root: string) => {
    fs.writeFileSync(path.join(root, "dekit.yaml"), "tasks: {}\n");
    return scriptedDekit({
      read: (command) =>
        command === "ls --json"
          ? lsJson({
              path: "web",
              state: "ready",
              live: true,
              spec: { label: "web", cmd: "echo 1", cwd },
            })
          : statusJson(true),
    });
  };

  it("restarts a process of the same name with another command after a yes", async () => {
    const { cwd, root } = projectFolder();
    const dekit = runningWeb(cwd, root);
    const { code, lines } = await start(cwd, ["-c", "echo 2", "web"], dekit, [true]);
    expect(lines[0]).toBe(
      'ask: web already runs "echo 1" in this folder. Replace it with "echo 2"?',
    );
    expect(dekit.calls).toContain("restart web");
    expect(dekit.calls).not.toContain("up");
    expect(code).toBe(0);
  });

  it("exits with code 1 and starts nothing after a no", async () => {
    const { cwd, root } = projectFolder();
    const dekit = runningWeb(cwd, root);
    const { code } = await start(cwd, ["-c", "echo 2", "web"], dekit, [false]);
    expect(code).toBe(1);
    expect(dekit.calls).toEqual(["ls --json"]);
    expect(dekit.written.size).toBe(0);
  });
});

describe("a Log folder muxa cannot write", () => {
  const unwritable = () => {
    const folder = projectFolder();
    fs.writeFileSync(path.join(folder.cwd, ".muxa", "logs"), "");
    return folder;
  };
  const stopped = () => scriptedDekit({ read: () => statusJson(false) });

  it("prints the warning before the question, and exits with code 1 after a no", async () => {
    const { cwd } = unwritable();
    const dekit = stopped();
    const { code, lines } = await start(cwd, ["-c", "echo 1", "web"], dekit, [false]);
    expect(lines[0]).toMatch(/^error: Warning: muxa cannot write log files in \.muxa\/logs: /u);
    expect(lines[1]).toBe("ask: Continue without log files?");
    expect(code).toBe(1);
    expect(dekit.calls).toEqual([]);
  });

  it("starts with no log files and no muxad config after a yes", async () => {
    const { cwd, root } = unwritable();
    const dekit = stopped();
    const { code } = await start(cwd, ["-c", "echo 1", "web"], dekit, [true]);
    expect(code).toBe(0);
    expect(dekit.calls).toEqual(["up", "reload --yes", "console", "runner status --json"]);
    expect(writtenConfig(dekit, root).tasks.web.log).toBeUndefined();
    expect(fs.existsSync(path.join(root, "muxad.json"))).toBe(false);
  });
});

describe("after the screen closes", () => {
  it("with -k, reports the process that ended and exits with its code", async () => {
    const { cwd, root } = projectFolder();
    const dekit = scriptedDekit({
      read: () => statusJson(false),
      onAttach: () =>
        fs.writeFileSync(
          path.join(root, "kill-others-ended.json"),
          JSON.stringify({ name: "web", exitCode: 3, signal: null }),
        ),
    });
    const { code, lines } = await start(cwd, ["-k", "-c", "exit 3", "web"], dekit);
    expect(lines).toEqual(["log: web exited with code 3, so muxa stopped every process."]);
    expect(code).toBe(3);
  });

  it("warns with the log-limits error muxad wrote during the run", async () => {
    const { cwd, root } = projectFolder();
    const dekit = scriptedDekit({
      read: () => statusJson(false),
      onAttach: () => fs.writeFileSync(path.join(root, "log-limits-error.txt"), "disk full"),
    });
    const { code, lines } = await start(cwd, ["-c", "echo 1", "web"], dekit);
    expect(lines).toEqual([
      "error: Warning: muxa cannot keep the log files in .muxa/logs under their size limits: disk full",
    ]);
    expect(code).toBe(0);
  });
});

describe("two processes with one name", () => {
  it("asks whether to continue, and exits with code 1 after a no", async () => {
    const { cwd } = projectFolder();
    const dekit = scriptedDekit();
    const { code, lines } = await start(
      cwd,
      ["-c", "echo 1", "web", "-c", "echo 2", "web"],
      dekit,
      [false],
    );
    expect(lines).toEqual([
      "error: Warning: Duplicate tab name detected: web",
      "ask: Continue with duplicate names?",
    ]);
    expect(code).toBe(1);
    expect(dekit.calls).toEqual([]);
  });
});
