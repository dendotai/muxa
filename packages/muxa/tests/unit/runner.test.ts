import * as fs from "node:fs";
import * as path from "node:path";
import {
  cleanupFixture,
  createRootPackageWorkspace,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { lsJson, scriptedDekit, statusJson } from "@tests/helpers/scripted-dekit";
import { afterEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { dirLayout } from "@/dir-layout";
import type { Process } from "@/processes";
import { buildDekitConfig, openRunner, runnerAt, toYaml } from "@/runner";

/** A process record, as planProcesses returns it, with the task path and log file of its name */
const processOf = (typed: string, command: string, more: Partial<Process> = {}): Process => {
  const taskPath = typed.replace(/[^A-Za-z0-9\-_.]/gu, "_");
  return {
    name: typed,
    typed,
    tabName: typed,
    command,
    needsShell: false,
    taskPath,
    logFile: `${taskPath}.log`,
    deps: [],
    added: false,
    job: false,
    ...more,
  };
};

let created: string[] = [];
afterEach(() => {
  created.forEach(cleanupFixture);
  created = [];
});

/** A project directory whose runner root under `title` holds a dekit.yaml, as after a start */
const startedDir = (...titles: string[]) => {
  const cwd = createRootPackageWorkspace();
  created.push(cwd);
  for (const title of titles) {
    fs.mkdirSync(path.join(cwd, ".muxa", title), { recursive: true });
    fs.writeFileSync(path.join(cwd, ".muxa", title, "dekit.yaml"), "tasks: {}\n");
  }
  return cwd;
};

describe("the runner root", () => {
  it("is in .muxa under the title, with a slash turned into _", () => {
    const cwd = createRootPackageWorkspace();
    created.push(cwd);
    expect(openRunner(dirLayout(cwd), "@acme/web", {}, scriptedDekit()).root).toBe(
      path.join(cwd, ".muxa", "@acme_web"),
    );
  });

  it("is in the user's state directory for a directory with no package.json", () => {
    const cwd = createTempWorkspace();
    created.push(cwd);
    const state = process.env.XDG_STATE_HOME;
    process.env.XDG_STATE_HOME = "/state";
    try {
      const { root } = openRunner(dirLayout(cwd), "a:b", {}, scriptedDekit());
      expect(path.dirname(path.dirname(root))).toBe("/state/muxa/runners");
      expect(path.basename(root)).toBe("a_b");
    } finally {
      if (state === undefined) delete process.env.XDG_STATE_HOME;
      else process.env.XDG_STATE_HOME = state;
    }
  });
});

describe("buildDekitConfig", () => {
  const env = { MUXA_RUNNING: "1" };

  it("runs a command that needs a shell through sh -c, and any other as a string", () => {
    const config = buildDekitConfig(
      [
        processOf("web", "npm run dev", { dir: "/repo/web" }),
        processOf("echo a && echo b", "echo a && echo b", { name: "", needsShell: true }),
      ],
      { cwd: "/repo", env },
    );
    expect(config.tasks).toEqual({
      web: { label: "web", cmd: "npm run dev", cwd: "/repo/web", autostart: true },
      echo_a____echo_b: {
        label: "echo a && echo b",
        cmd: ["sh", "-c", "echo a && echo b"],
        cwd: "/repo",
        autostart: true,
      },
    });
  });

  it("gives each task its log file in append mode", () => {
    const config = buildDekitConfig([processOf("Web App", "echo 1")], {
      cwd: "/repo",
      logDir: "/repo/.muxa/logs",
      env,
    });
    expect(config.tasks.Web_App?.log).toEqual({
      file: "/repo/.muxa/logs/Web_App.log",
      mode: "append",
    });
  });

  it("sets mouse_scroll_speed for every task only when Settings set it", () => {
    const processes = [processOf("a", "echo 1")];
    expect(buildDekitConfig(processes, { cwd: "/", env }).defaults).toEqual({ env });
    expect(buildDekitConfig(processes, { cwd: "/", env, mouseScrollSpeed: 2 }).defaults).toEqual({
      env,
      mouse_scroll_speed: 2,
    });
  });
  it("writes the start order, the ready check, and an added dependency's tag and job type", () => {
    const config = buildDekitConfig(
      [
        processOf("api", "x", { deps: ["db", "migrate"] }),
        processOf("db", "y", { added: true, ready: { log: "Attaching to db-1" } }),
        processOf("migrate", "z", { added: true, job: true }),
      ],
      { cwd: "/repo", env },
    );
    expect(config.tasks).toEqual({
      api: { label: "api", cmd: "x", cwd: "/repo", autostart: true, deps: ["db", "migrate"] },
      db: {
        label: "db *",
        cmd: "y",
        cwd: "/repo",
        autostart: true,
        ready: { log: "Attaching to db-1" },
        tags: ["added-dependency"],
      },
      migrate: {
        label: "migrate *",
        cmd: "z",
        cwd: "/repo",
        autostart: true,
        tags: ["added-dependency"],
        type: "job",
      },
    });
  });
});

describe("toYaml", () => {
  it("writes YAML that reads back as the same config", () => {
    const config = buildDekitConfig(
      [processOf("x: y", `echo "a: b" # 'c'\n`, { needsShell: true })],
      { cwd: "/repo", logDir: "/repo/logs", env: { MUXA_RUNNING: "1" }, mouseScrollSpeed: 3 },
    );
    expect(parseYaml(toYaml(config))).toEqual(config);
  });
});

describe("muxad in dekit.yaml", () => {
  const env = { MUXA_RUNNING: "1" };
  const processes = [processOf("web", "echo 1")];
  const muxad = { cmd: ["/bin/node", "/muxa/dist/index.js"], cwd: "/repo/.muxa/repo" };

  it("is left out when muxa writes no log files", () => {
    expect(buildDekitConfig(processes, { cwd: "/repo", env }).on_init).toBeUndefined();
  });

  it("reads back from the YAML as the same config", () => {
    const config = buildDekitConfig(processes, { cwd: "/repo", env, muxad });
    expect(parseYaml(toYaml(config))).toEqual(config);
  });
});

describe("a start", () => {
  const options = (cwd: string) => ({ layout: dirLayout(cwd), env: { MUXA_RUNNING: "1" } });

  it("writes dekit.yaml, then runs up and reload, with the step before them in between", () => {
    const cwd = startedDir();
    const dekit = scriptedDekit();
    const runner = openRunner(dirLayout(cwd), "dev", {}, dekit);
    runner.start([processOf("web", "echo 1")], options(cwd), undefined, () =>
      dekit.calls.push("before"),
    );
    const config = parseYaml(dekit.written.get(path.join(runner.root, "dekit.yaml")) ?? "");
    expect(Object.keys(config.tasks)).toEqual(["web"]);
    expect(config.on_init.commands[1].target).toBe("@muxa/muxad");
    expect(dekit.calls).toEqual(["before", "up", "reload --yes"]);
  });

  it("skips the step before the start when the dekit starts no process, as in test mode", () => {
    const cwd = startedDir();
    const dekit = { ...scriptedDekit(), startsProcesses: false };
    let ran = false;
    openRunner(dirLayout(cwd), "dev", {}, dekit).start(
      [processOf("web", "echo 1")],
      options(cwd),
      undefined,
      () => {
        ran = true;
      },
    );
    expect(ran).toBe(false);
  });

  it("stops the runner under another title that runs, and asks nothing of one that does not", () => {
    const cwd = startedDir("old", "older");
    const dekit = scriptedDekit({
      read: (command) => (command === "runner status --json" ? statusJson(true) : undefined),
    });
    // Each `-C` names its root, so the stops are told apart by the order of the roots
    const roots: string[] = [];
    const run = dekit.run.bind(dekit);
    dekit.run = (args) => {
      roots.push(args[1] ?? "");
      return run(args);
    };
    openRunner(dirLayout(cwd), "dev", {}, dekit).start([processOf("web", "echo 1")], options(cwd));
    expect(roots.slice(0, 2).sort()).toEqual(
      [path.join(cwd, ".muxa", "old"), path.join(cwd, ".muxa", "older")].sort(),
    );
    expect(dekit.calls.filter((call) => call === "runner stop")).toHaveLength(2);
  });

  it("keeps every task of the runner that runs, and starts and restarts only the joined ones", () => {
    const cwd = startedDir("dev");
    const dekit = scriptedDekit({
      read: (command) =>
        command === "ls --json"
          ? lsJson(
              {
                path: "db",
                state: "running",
                live: true,
                spec: {
                  label: "db *",
                  cmd: ["docker", "compose", "up", "db"],
                  cwd: "/repo",
                  ready: { log: "Attaching to db-1" },
                  tags: ["added-dependency"],
                },
              },
              {
                path: "migrate",
                state: "done",
                spec: { label: "migrate *", cmd: "y", cwd: "/repo", type: "job" },
              },
            )
          : undefined,
    });
    const runner = openRunner(dirLayout(cwd), "dev", {}, dekit);
    runner.start([processOf("web", "echo 1"), processOf("api", "echo 2")], options(cwd), {
      start: ["web"],
      restart: ["api"],
    });
    const config = parseYaml(dekit.written.get(path.join(runner.root, "dekit.yaml")) ?? "");
    expect(Object.keys(config.tasks)).toEqual(["db", "migrate", "web", "api"]);
    expect(config.tasks.db).toEqual({
      label: "db *",
      cmd: ["docker", "compose", "up", "db"],
      cwd: "/repo",
      autostart: true,
      ready: { log: "Attaching to db-1" },
      tags: ["added-dependency"],
    });
    expect(config.tasks.migrate.type).toBe("job");
    expect(dekit.calls.filter((call) => call !== "ls --json")).toEqual([
      "reload --yes",
      "start web",
      "restart api",
    ]);
  });

  it("names the command that failed and dekit's error", () => {
    const cwd = startedDir();
    const dekit = scriptedDekit({
      fail: (command) => (command === "up" ? "no runner" : undefined),
    });
    const runner = openRunner(dirLayout(cwd), "dev", {}, dekit);
    expect(() => runner.start([processOf("web", "echo 1")], options(cwd))).toThrow(
      `dekit '-C' '${runner.root}' 'up' failed: no runner`,
    );
  });
});

describe("a second start", () => {
  const running = (task: object) => scriptedDekit({ read: () => lsJson(task) });

  it("leaves a process with the same command that runs, and starts one that ended", () => {
    const cwd = startedDir("dev");
    const spec = { label: "web", cmd: "echo 1", cwd };
    const runs = openRunner(
      dirLayout(cwd),
      "dev",
      {},
      running({ path: "web", state: "ready", live: true, spec }),
    );
    expect(runs.compare([processOf("web", "echo 1")], cwd)).toEqual({ start: [], changed: [] });
    const ended = openRunner(
      dirLayout(cwd),
      "dev",
      {},
      running({ path: "web", state: "exited", spec }),
    );
    expect(ended.compare([processOf("web", "echo 1")], cwd)).toEqual({
      start: ["web"],
      changed: [],
    });
  });

  it("starts a new process, and names the old and new command of a changed one", () => {
    const cwd = startedDir("dev");
    const runner = openRunner(
      dirLayout(cwd),
      "dev",
      {},
      running({
        path: "web",
        state: "ready",
        live: true,
        spec: { label: "web", cmd: ["sh", "-c", "echo 1 && echo 2"], cwd },
      }),
    );
    expect(runner.compare([processOf("web", "echo 3"), processOf("api", "echo 4")], cwd)).toEqual({
      start: ["api"],
      changed: [{ taskPath: "web", label: "web", current: "echo 1 && echo 2", next: "echo 3" }],
    });
  });
});

describe("the processes of a runner", () => {
  it("take their name without the ` *` of an added dependency, and an exit only when they exited", () => {
    const cwd = startedDir("dev");
    const dekit = scriptedDekit({
      read: () =>
        lsJson(
          {
            path: "db",
            state: "running",
            live: true,
            spec: { label: "db *", tags: ["added-dependency"] },
          },
          { path: "web", state: "idle", spec: { label: "db *" } },
          { path: "api", state: "exited", exit_code: 3, spec: { label: "api" } },
        ),
    });
    expect(openRunner(dirLayout(cwd), "dev", {}, dekit).processes()).toEqual([
      { taskPath: "db", name: "db", live: true },
      { taskPath: "web", name: "db *", live: false },
      { taskPath: "api", name: "api", live: false, exit: { code: 3, signal: null } },
    ]);
  });

  it("are undefined when no muxa started a runner in the root, with no question to dekit", () => {
    const cwd = startedDir();
    const dekit = scriptedDekit({ read: () => lsJson() });
    expect(openRunner(dirLayout(cwd), "dev", {}, dekit).processes()).toBeUndefined();
    expect(dekit.calls).toEqual([]);
  });
});

describe("after the screen closes", () => {
  const task = (taskPath: string, live: boolean) => ({
    path: taskPath,
    state: live ? "ready" : "idle",
    ...(live && { live: true }),
    spec: { label: taskPath },
  });

  it("names the processes that keep running, a process that waits on its dependency included", async () => {
    const cwd = startedDir("dev");
    const dekit = scriptedDekit({
      read: (command) =>
        command === "ls --json"
          ? lsJson(task("db", true), { ...task("api", true), state: "idle" }, task("web", false))
          : statusJson(true),
    });
    expect(await openRunner(dirLayout(cwd), "dev", {}, dekit).attach()).toEqual({
      code: 0,
      leftRunning: ["db", "api"],
    });
    expect(dekit.calls).not.toContain("runner stop");
  });

  it("stops the runner when no process keeps running", async () => {
    const cwd = startedDir("dev");
    const dekit = scriptedDekit({
      read: (command) => (command === "ls --json" ? lsJson(task("web", false)) : statusJson(true)),
    });
    expect(await openRunner(dirLayout(cwd), "dev", {}, dekit).attach()).toEqual({
      code: 0,
      leftRunning: [],
    });
    expect(dekit.calls.at(-1)).toBe("runner stop");
  });

  it("reports no error when a quit choice stops the runner between the check and the stop", async () => {
    const cwd = startedDir("dev");
    const statuses = [true, false];
    const dekit = scriptedDekit({
      read: (command) =>
        command === "ls --json"
          ? lsJson(task("web", false))
          : statusJson(statuses.shift() ?? false),
      fail: () => "runner is stopping",
    });
    expect(await openRunner(dirLayout(cwd), "dev", {}, dekit).attach()).toEqual({
      code: 0,
      leftRunning: [],
    });
  });

  it("reports the stop's error when the runner still runs after it", async () => {
    const cwd = startedDir("dev");
    const dekit = scriptedDekit({
      read: (command) => (command === "ls --json" ? lsJson(task("web", false)) : statusJson(true)),
      fail: () => "socket closed",
    });
    const result = await openRunner(dirLayout(cwd), "dev", {}, dekit).attach();
    expect(result.stopError).toContain("socket closed");
  });

  it("stops the runner on a signal, and asks it for no processes after", async () => {
    const cwd = startedDir("dev");
    const dekit = scriptedDekit({
      read: (command) => (command === "ls --json" ? lsJson(task("web", true)) : statusJson(false)),
      onAttach: () => process.emit("SIGHUP"),
    });
    expect(await openRunner(dirLayout(cwd), "dev", {}, dekit).attach()).toEqual({
      code: 0,
      leftRunning: [],
    });
    expect(dekit.calls).toEqual(["console", "runner stop", "runner status --json"]);
  });
});

describe("a process control", () => {
  it("fails with dekit's own error", () => {
    const dekit = scriptedDekit({ fail: () => "Error: socket closed" });
    expect(() => runnerAt("/repo/.muxa/dev", dekit).control("restart", "web")).toThrow(
      "Error: socket closed",
    );
    expect(dekit.calls).toEqual(["restart web"]);
  });
});
