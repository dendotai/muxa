import * as fs from "node:fs";
import * as path from "node:path";
import {
  cleanupFixture,
  createRootPackageWorkspace,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { afterEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import type { Process } from "@/processes";
import {
  buildDekitConfig,
  mergeTasks,
  otherRoots,
  type RunnerTask,
  runnerRoot,
  taskName,
  toYaml,
} from "@/runner";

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

describe("runnerRoot", () => {
  let created: string[] = [];
  afterEach(() => {
    created.forEach(cleanupFixture);
    created = [];
  });

  it("puts the root in .muxa under the title, with a slash turned into _", () => {
    const cwd = createRootPackageWorkspace();
    created.push(cwd);
    expect(runnerRoot(cwd, "@acme/web")).toBe(path.join(cwd, ".muxa", "@acme_web"));
  });

  it("puts the root of a folder with no package.json in the user's state folder", () => {
    const cwd = createTempWorkspace();
    created.push(cwd);
    const state = process.env.XDG_STATE_HOME;
    process.env.XDG_STATE_HOME = "/state";
    try {
      const root = runnerRoot(cwd, "a:b");
      expect(path.dirname(path.dirname(root))).toBe("/state/muxa/runners");
      expect(path.basename(root)).toBe("a_b");
    } finally {
      if (state === undefined) delete process.env.XDG_STATE_HOME;
      else process.env.XDG_STATE_HOME = state;
    }
  });

  it("lists the roots under other titles that hold a dekit.yaml", () => {
    const cwd = createRootPackageWorkspace();
    created.push(cwd);
    for (const dir of ["old", "logs", "new"])
      fs.mkdirSync(path.join(cwd, ".muxa", dir), { recursive: true });
    fs.writeFileSync(path.join(cwd, ".muxa", "old", "dekit.yaml"), "tasks: {}\n");
    fs.writeFileSync(path.join(cwd, ".muxa", "new", "dekit.yaml"), "tasks: {}\n");
    expect(otherRoots(path.join(cwd, ".muxa", "new"))).toEqual([path.join(cwd, ".muxa", "old")]);
  });
});

describe("buildDekitConfig", () => {
  const env = { MUXA_RUNNING: "1" };

  it("runs a command that needs a shell through sh -c, and any other as a string", () => {
    const config = buildDekitConfig(
      [
        processOf("web", "npm run dev", { folder: "/repo/web" }),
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

describe("an added dependency in the runner", () => {
  const added: RunnerTask = {
    path: "db",
    state: "running",
    spec: {
      label: "db *",
      cmd: ["docker", "compose", "up", "db"],
      cwd: "/repo",
      ready: { log: "Attaching to db-1" },
      tags: ["added-dependency"],
    },
  };

  it("takes its name without the ` *` of its tab", () => {
    expect(taskName(added)).toBe("db");
    expect(taskName({ ...added, spec: { label: "db *" } })).toBe("db *");
  });

  it("keeps its deps, ready check, tags, and type when a later start reloads the runner", () => {
    const dependent: RunnerTask = {
      path: "backend",
      state: "running",
      spec: { label: "backend", cmd: "x", cwd: "/repo", deps: ["db"] },
    };
    const job: RunnerTask = {
      path: "migrate",
      state: "done",
      spec: { label: "migrate *", cmd: "y", cwd: "/repo", type: "job", tags: ["added-dependency"] },
    };
    expect(mergeTasks([added, dependent, job], {})).toEqual({
      db: { ...added.spec, autostart: true } as never,
      backend: { ...dependent.spec, autostart: true } as never,
      migrate: { ...job.spec, autostart: true } as never,
    });
  });
});
