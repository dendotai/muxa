import * as fs from "node:fs";
import * as path from "node:path";
import {
  cleanupFixture,
  createRootPackageWorkspace,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { lsJson, scriptedDekit, statusJson } from "@tests/helpers/scripted-dekit";
import { waitUntil } from "@tests/helpers/wait-until";
import { afterEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { dirLayout } from "@/dir-layout";
import type { Process } from "@/processes";
import { type DekitTask, openRunner, realDekit, runnerAt, type StartPlan } from "@/runner";

/** A process record, as planProcesses returns it, with the task path and log file of its name */
const processOf = (typed: string, command: string, more: Partial<Process> = {}): Process => {
  const taskPath = typed.replace(/[^A-Za-z0-9\-_.]/gu, "_");
  return {
    name: typed,
    typed,
    tabName: typed,
    command,
    taskPath,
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
    fs.mkdirSync(path.join(cwd, ".muxa", "runners", title), { recursive: true });
    fs.writeFileSync(path.join(cwd, ".muxa", "runners", title, "dekit.yaml"), "tasks: {}\n");
  }
  return cwd;
};

describe("the runner root", () => {
  it("is in .muxa/runners under the title, with a slash turned into _", () => {
    const cwd = createRootPackageWorkspace();
    created.push(cwd);
    expect(openRunner(dirLayout(cwd), "@acme/web", scriptedDekit()).root).toBe(
      path.join(cwd, ".muxa", "runners", "@acme_web"),
    );
  });

  it.each([".gitignore", "logs"])(
    "keeps the title %s apart from muxa's files in .muxa",
    (title) => {
      const cwd = createRootPackageWorkspace();
      created.push(cwd);
      const { root } = openRunner(dirLayout(cwd), title, scriptedDekit());

      expect(root).toBe(path.join(cwd, ".muxa", "runners", title));
    },
  );

  it("is in the user's state directory for a directory with no package.json", () => {
    const cwd = createTempWorkspace();
    created.push(cwd);
    const state = process.env.XDG_STATE_HOME;
    process.env.XDG_STATE_HOME = "/state";
    try {
      const { root } = openRunner(dirLayout(cwd), "a:b", scriptedDekit());
      expect(path.dirname(path.dirname(root))).toBe("/state/muxa/runners");
      expect(path.basename(root)).toBe("a_b");
    } finally {
      if (state === undefined) delete process.env.XDG_STATE_HOME;
      else process.env.XDG_STATE_HOME = state;
    }
  });
});

describe("a start", () => {
  const options = (cwd: string) => ({ layout: dirLayout(cwd), env: { MUXA_RUNNING: "1" } });

  it("writes dekit.yaml with muxad, then starts the runner and its processes", () => {
    const cwd = startedDir();
    const dekit = scriptedDekit();
    const runner = openRunner(dirLayout(cwd), "dev", dekit);
    runner.start(
      runner.plan(() => [processOf("web", "echo 1")], cwd),
      options(cwd),
    );
    const config = parseYaml(dekit.written.get(path.join(runner.root, "dekit.yaml")) ?? "");
    expect(Object.keys(config.tasks)).toEqual(["web"]);
    expect(config.on_init.commands[1].target).toBe("@muxa/muxad");
    expect(dekit.calls).toEqual(["runner start", "reload --yes", "up"]);
  });

  it("keeps the saved processes beside its own after Save and quit, each with the command typed last", () => {
    const cwd = startedDir("dev");
    const saved = (name: string, cmd: string) => ({
      path: name,
      state: "idle",
      spec: { label: name, cmd, cwd, autostart: true },
    });
    const dekit = scriptedDekit({
      // dekit gives the saved tasks only once the runner runs
      read: (command) =>
        command === "ls --json" && dekit.calls.includes("runner start")
          ? lsJson(saved("api", "echo 1"), saved("web", "echo 2"))
          : undefined,
    });
    const runner = openRunner(dirLayout(cwd), "dev", dekit);
    runner.start(
      runner.plan(() => [processOf("web", "echo 3"), processOf("other", "echo 4")], cwd),
      options(cwd),
    );
    const config = parseYaml(dekit.written.get(path.join(runner.root, "dekit.yaml")) ?? "");
    expect(
      Object.entries<DekitTask>(config.tasks).map(([name, { cmd }]) => `${name}: ${cmd}`),
    ).toEqual(["api: echo 1", "web: echo 3", "other: echo 4"]);
    // The reload comes before `up`, so no process starts with its saved command
    expect(dekit.calls).toEqual(["ls --json", "runner start", "ls --json", "reload --yes", "up"]);
  });

  it("gives dekit a cmd: ready check with a shell's syntax through sh -c, and one without as typed", () => {
    const cwd = startedDir();
    const dekit = scriptedDekit();
    const runner = openRunner(dirLayout(cwd), "dev", dekit);
    runner.start(
      runner.plan(
        () => [
          processOf("db", "echo db", { ready: { cmd: "pg_isready | grep ok" } }),
          processOf("web", "echo web", { ready: { cmd: "pg_isready -h localhost" } }),
        ],
        cwd,
      ),
      options(cwd),
    );
    const config = parseYaml(dekit.written.get(path.join(runner.root, "dekit.yaml")) ?? "");
    expect(config.tasks.db.ready).toEqual({ cmd: ["sh", "-c", "pg_isready | grep ok"] });
    expect(config.tasks.web.ready).toEqual({ cmd: "pg_isready -h localhost" });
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
    openRunner(dirLayout(cwd), "dev", dekit).stopOtherTitles();
    expect(roots.slice(0, 2).sort()).toEqual(
      [
        path.join(cwd, ".muxa", "runners", "old"),
        path.join(cwd, ".muxa", "runners", "older"),
      ].sort(),
    );
    expect(dekit.calls.filter((call) => call === "runner stop")).toHaveLength(2);
  });

  it("keeps every task of the runner that runs, and starts and restarts only the planned ones, from one read", () => {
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
              {
                path: "api",
                state: "ready",
                live: true,
                spec: { label: "api", cmd: "echo 0", cwd },
              },
            )
          : undefined,
    });
    const runner = openRunner(dirLayout(cwd), "dev", dekit);
    const plan = runner.plan(() => [processOf("web", "echo 1"), processOf("api", "echo 2")], cwd);
    runner.start(plan, options(cwd));
    const config = parseYaml(dekit.written.get(path.join(runner.root, "dekit.yaml")) ?? "");
    expect(Object.keys(config.tasks)).toEqual(["db", "migrate", "api", "web"]);
    expect(config.tasks.api.cmd).toBe("echo 2");
    expect(dekit.calls).toEqual(["ls --json", "reload --yes", "start web", "restart api"]);
  });

  it("keeps every key of a task of the runner, and sets it to autostart and append its log", () => {
    const cwd = startedDir("dev");
    const spec: Required<DekitTask> = {
      label: "migrate *",
      cmd: ["docker", "compose", "up", "--no-deps", "migrate"],
      cwd: "/repo",
      autostart: true,
      log: { file: "/repo/.muxa/logs/migrate.log", mode: "append" },
      deps: ["db"],
      ready: { log: "Attaching to migrate-1" },
      tags: ["added-dependency"],
      type: "job",
    };
    const dekitSpec = {
      ...spec,
      autostart: false,
      log: { enabled: true, file: spec.log.file, mode: "truncate" },
    };
    const dekit = scriptedDekit({
      read: (command) =>
        command === "ls --json"
          ? lsJson({ path: "migrate", state: "running", live: true, spec: dekitSpec })
          : undefined,
    });
    const runner = openRunner(dirLayout(cwd), "dev", dekit);
    runner.start(
      runner.plan(() => [processOf("web", "echo 1")], cwd),
      options(cwd),
    );
    const config = parseYaml(dekit.written.get(path.join(runner.root, "dekit.yaml")) ?? "");
    expect(config.tasks.migrate).toEqual({ ...spec, log: { enabled: true, ...spec.log } });
  });

  it("keeps an empty object in the spec of a task of the runner", () => {
    const cwd = startedDir("dev");
    const spec = { label: "db", cmd: "echo 1", cwd, env: {} };
    const dekit = scriptedDekit({
      read: () => lsJson({ path: "db", state: "ready", live: true, spec }),
    });
    const runner = openRunner(dirLayout(cwd), "dev", dekit);
    runner.start(
      runner.plan(() => [processOf("web", "echo 1")], cwd),
      options(cwd),
    );
    const config = parseYaml(dekit.written.get(path.join(runner.root, "dekit.yaml")) ?? "");
    expect(config.tasks.db.env).toEqual({});
  });

  it("starts a Compose service that must complete as dekit's job", () => {
    const cwd = startedDir();
    const dekit = scriptedDekit();
    const runner = openRunner(dirLayout(cwd), "dev", dekit);
    runner.start(
      runner.plan(() => [processOf("migrate", "echo 1", { job: true })], cwd),
      options(cwd),
    );
    const config = parseYaml(dekit.written.get(path.join(runner.root, "dekit.yaml")) ?? "");
    expect(config.tasks.migrate.type).toBe("job");
  });

  it.each([
    ["its error", { status: 1, stdout: "", stderr: "no runner\n" }, "'up' failed: no runner"],
    [
      "its output with no error",
      { status: 1, stdout: "no runner\n", stderr: "" },
      "'up' failed: no runner",
    ],
    [
      "why dekit did not start",
      { status: null, stdout: "", stderr: "", error: new Error("spawn EACCES") },
      "muxa cannot start dekit: spawn EACCES",
    ],
  ])("stops on a command that fails, with %s", (_, result, message) => {
    const cwd = startedDir();
    const dekit = scriptedDekit({ fail: (command) => (command === "up" ? result : undefined) });
    const runner = openRunner(dirLayout(cwd), "dev", dekit);
    expect(() =>
      runner.start(
        runner.plan(() => [processOf("web", "echo 1")], cwd),
        options(cwd),
      ),
    ).toThrow(message);
  });
});

describe("a start plan", () => {
  const running = (...tasks: object[]) => scriptedDekit({ read: () => lsJson(...tasks) });
  /** The plan's parts that a start reads, without the processes and tasks it hands back to the Runner */
  const parts = ({ joins, changed, started, endedBefore }: StartPlan) => ({
    joins,
    changed,
    started: started.map(({ taskPath }) => taskPath),
    endedBefore,
  });

  it("starts every process when no muxa started a runner in the root, with no question to dekit", () => {
    const cwd = startedDir();
    const dekit = running();
    const plan = openRunner(dirLayout(cwd), "dev", dekit).plan(
      () => [processOf("web", "echo 1"), processOf("api", "echo 2")],
      cwd,
    );
    expect(parts(plan)).toEqual({
      joins: false,
      changed: [],
      started: ["web", "api"],
      endedBefore: [],
    });
    expect(dekit.calls).toEqual([]);
  });

  it("leaves a process with the same command that runs, and starts one that ended", () => {
    const cwd = startedDir("dev");
    const spec = { label: "web", cmd: ["echo", "1"], cwd };
    const runs = openRunner(
      dirLayout(cwd),
      "dev",
      running({ path: "web", state: "ready", live: true, spec }),
    );
    expect(parts(runs.plan(() => [processOf("web", "echo 1")], cwd))).toEqual({
      joins: true,
      changed: [],
      started: [],
      endedBefore: [],
    });
    const ended = openRunner(
      dirLayout(cwd),
      "dev",
      running({ path: "web", state: "exited", exit_code: 1, spec }),
    );
    expect(parts(ended.plan(() => [processOf("web", "echo 1")], cwd))).toEqual({
      joins: true,
      changed: [],
      started: ["web"],
      endedBefore: [],
    });
  });

  it("starts a new process, and names the old and new command of a changed one", () => {
    const cwd = startedDir("dev");
    const runner = openRunner(
      dirLayout(cwd),
      "dev",
      running({
        path: "web",
        state: "ready",
        live: true,
        spec: { label: "web", cmd: ["sh", "-c", "echo 1 && echo 2"], cwd },
      }),
    );
    expect(
      parts(runner.plan(() => [processOf("web", "echo 3"), processOf("api", "echo 4")], cwd)),
    ).toEqual({
      joins: true,
      changed: [{ taskPath: "web", label: "web", current: "echo 1 && echo 2", next: "echo 3" }],
      started: ["web", "api"],
      endedBefore: [],
    });
  });

  it("lists the processes that exited before this start and do not start again", () => {
    const cwd = startedDir("dev");
    const runner = openRunner(
      dirLayout(cwd),
      "dev",
      running(
        { path: "api", state: "exited", exit_code: 3, spec: { label: "api", cmd: "echo 2", cwd } },
        { path: "db", state: "idle", spec: { label: "db", cmd: "echo 3", cwd } },
        { path: "web", state: "exited", exit_code: 1, spec: { label: "web", cmd: "echo 1", cwd } },
      ),
    );
    expect(parts(runner.plan(() => [processOf("web", "echo 1")], cwd))).toEqual({
      joins: true,
      changed: [],
      started: ["web"],
      endedBefore: ["api"],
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
    expect(openRunner(dirLayout(cwd), "dev", dekit).processes()).toEqual([
      { taskPath: "db", name: "db", live: true, state: "running" },
      { taskPath: "web", name: "db *", live: false, state: "idle" },
      {
        taskPath: "api",
        name: "api",
        live: false,
        state: "exited",
        exit: { code: 3, signal: null },
      },
    ]);
  });

  it("have the signal that ended them, with no exit code", () => {
    const cwd = startedDir("dev");
    const killed = { path: "web", state: "exited", signal: 9, spec: { label: "web" } };
    const dekit = scriptedDekit({ read: () => lsJson(killed) });
    expect(openRunner(dirLayout(cwd), "dev", dekit).processes()?.[0]?.exit).toEqual({
      code: null,
      signal: 9,
    });
  });

  it("are read from dekit at each call", () => {
    const cwd = startedDir("dev");
    const answers = [
      lsJson({ path: "web", state: "ready", live: true, spec: { label: "web" } }),
      lsJson({ path: "web", state: "idle", spec: { label: "web" } }),
    ];
    const runner = openRunner(
      dirLayout(cwd),
      "dev",
      scriptedDekit({ read: () => answers.shift() }),
    );
    expect(runner.processes()?.[0]?.live).toBe(true);
    expect(runner.processes()?.[0]?.live).toBe(false);
  });

  it("are undefined, and the runner counts as stopped, when dekit prints no JSON", () => {
    const cwd = startedDir("dev");
    const runner = openRunner(
      dirLayout(cwd),
      "dev",
      scriptedDekit({ read: () => "a new version of dekit is out" }),
    );
    expect(runner.processes()).toBeUndefined();
    expect(runner.runs()).toBe(false);
  });

  it("are undefined when no muxa started a runner in the root, with no question to dekit", () => {
    const cwd = startedDir();
    const dekit = scriptedDekit({ read: () => lsJson() });
    expect(openRunner(dirLayout(cwd), "dev", dekit).processes()).toBeUndefined();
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
    expect(await openRunner(dirLayout(cwd), "dev", dekit).attach()).toEqual({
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
    expect(await openRunner(dirLayout(cwd), "dev", dekit).attach()).toEqual({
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
    expect(await openRunner(dirLayout(cwd), "dev", dekit).attach()).toEqual({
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
    const result = await openRunner(dirLayout(cwd), "dev", dekit).attach();
    expect(result.stopError).toContain("socket closed");
  });

  it("gives a shell's exit code when the console ends on a signal", async () => {
    const cwd = startedDir("dev");
    const dekit = scriptedDekit({
      read: (command) => (command === "ls --json" ? lsJson(task("web", false)) : statusJson(true)),
      exit: { code: null, signal: "SIGTERM" },
    });
    expect((await openRunner(dirLayout(cwd), "dev", dekit).attach()).code).toBe(143);
  });

  it("stops the runner once when a second signal comes while it stops", async () => {
    const cwd = startedDir("dev");
    const dekit = scriptedDekit({
      read: () => statusJson(false),
      onAttach: () => {
        process.emit("SIGHUP");
        process.emit("SIGHUP");
      },
    });
    await openRunner(dirLayout(cwd), "dev", dekit).attach();
    expect(dekit.calls.filter((call) => call === "runner stop")).toHaveLength(1);
  });

  it("stops the runner on a signal, and asks it for no processes after", async () => {
    const cwd = startedDir("dev");
    const dekit = scriptedDekit({
      read: (command) => (command === "ls --json" ? lsJson(task("web", true)) : statusJson(false)),
      onAttach: () => process.emit("SIGHUP"),
    });
    expect(await openRunner(dirLayout(cwd), "dev", dekit).attach()).toEqual({
      code: 0,
      leftRunning: [],
    });
    expect(dekit.calls).toEqual(["console", "runner stop", "runner status --json"]);
  });
});

describe("a process control", () => {
  it("fails with dekit's own error", () => {
    const dekit = scriptedDekit({ fail: () => "Error: socket closed" });
    expect(() => runnerAt("/repo/.muxa/runners/dev", dekit).control("restart", "web")).toThrow(
      "Error: socket closed",
    );
    expect(dekit.calls).toEqual(["restart web"]);
  });

  describe("a stop with a wait", () => {
    // `ls --json` reads only a root with a dekit.yaml
    const root = () => path.join(startedDir("dev"), ".muxa", "runners", "dev");
    const stopWeb = "stop web --wait --wait-timeout 30000ms";

    it("waits through dekit's own wait, and gives down", () => {
      const dekit = scriptedDekit();
      expect(runnerAt(root(), dekit).stopAndWait("web", 30_000)).toBe("down");
      expect(dekit.calls).toEqual([stopWeb]);
    });

    it("gives late when dekit's wait times out", () => {
      const dekit = scriptedDekit({
        fail: () => ({ status: 124, stdout: "", stderr: "Timed out after 30s." }),
      });
      expect(runnerAt(root(), dekit).stopAndWait("web", 30_000)).toBe("late");
    });

    it("gives needed when the process runs on after dekit's wait fails", () => {
      const dekit = scriptedDekit({
        fail: () => "web: stopping: api still needs it, so it keeps running",
        read: () => lsJson({ path: "web", state: "ready", live: true, spec: { label: "web" } }),
      });
      expect(runnerAt(root(), dekit).stopAndWait("web", 30_000)).toBe("needed");
      expect(dekit.calls).toEqual([stopWeb, "ls --json"]);
    });

    it("fails with dekit's own error when the process does not run on", () => {
      const dekit = scriptedDekit({
        fail: () => "Error: no task matches 'web'",
        read: () => lsJson(),
      });
      expect(() => runnerAt(root(), dekit).stopAndWait("web", 30_000)).toThrow(
        "Error: no task matches 'web'",
      );
    });
  });
});

describe("the real dekit", () => {
  /** A dekit whose program is the shell script `script` */
  const dekitOf = (script: string) => {
    const dir = createTempWorkspace("muxa-fake-dekit");
    created.push(dir);
    const file = path.join(dir, "dekit");
    fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    return { dekit: realDekit(() => file), dir };
  };

  it("gives a command's output, errors and exit code", () => {
    const { dekit } = dekitOf('echo "out $*"; echo err >&2; exit 3');
    expect(dekit.read(["ls", "--json"])).toEqual({
      status: 3,
      stdout: "out ls --json\n",
      stderr: "err\n",
    });
  });

  it("gives the reason, and empty output, when its program does not start", () => {
    const missing = realDekit(() => "/nonexistent/dekit");
    expect(missing.run(["up"])).toEqual({
      status: null,
      stdout: "",
      stderr: "",
      error: expect.objectContaining({ code: "ENOENT" }),
    });
  });

  it("stops the runner from muxad in a process group of its own, so the stop of muxad leaves it running", async () => {
    const { dekit, dir } = dekitOf('echo "$* $$ $(ps -o pgid= -p $$)" > "$2/stop"');
    runnerAt(dir, dekit).stop();
    const stop = path.join(dir, "stop");
    await waitUntil(
      () => fs.existsSync(stop) && fs.readFileSync(stop, "utf8").endsWith("\n"),
      "dekit ran",
    );
    const [, , command, verb, pid, group] = fs.readFileSync(stop, "utf8").trim().split(/\s+/);
    expect([command, verb]).toEqual(["runner", "stop"]);
    expect(group).toBe(pid);
  });
});
