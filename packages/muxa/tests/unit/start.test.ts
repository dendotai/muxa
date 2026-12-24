import * as fs from "node:fs";
import * as path from "node:path";
import { recordedContext } from "@tests/helpers/command-context";
import { withFakeDocker } from "@tests/helpers/fake-docker";
import { exitedTask, type FakeRunner, fakeRunner } from "@tests/helpers/fake-runner";
import {
  breakLogDir,
  createRootDir,
  createTempDir,
  deleteCreatedDirs,
} from "@tests/helpers/fixture-helpers";
import { parseStart } from "@tests/helpers/parse-start";
import {
  lsJson,
  type ScriptedDekit,
  scriptedDekit,
  statusJson,
} from "@tests/helpers/scripted-dekit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse as parseYaml } from "yaml";
import { composeCommand } from "@/compose";
import { runMuxad } from "@/muxad";
import { realStartFiles, runStart } from "@/start";
import { testModeStartFiles } from "@/test-mode";

beforeEach(() => {
  // The start adds its Log directory to the log directory list in the user's state directory
  vi.stubEnv("XDG_STATE_HOME", createTempDir("muxa-state"));
});
afterEach(() => {
  deleteCreatedDirs();
  vi.unstubAllEnvs();
});

/** A project directory named `root` in its package.json, with the runner root of that title */
const projectDir = () => {
  const cwd = createRootDir();
  const root = path.join(cwd, ".muxa", "runners", "root");
  fs.mkdirSync(root, { recursive: true });
  return { cwd, root };
};

/** Runs a start with `args`; each printed line and question goes to `lines` in order */
const start = async (
  cwd: string,
  args: string[],
  dekit: ScriptedDekit,
  answers: boolean[] = [],
  testMode = false,
) => {
  const context = recordedContext(cwd, { answers, dekit, testMode });
  const code = await runStart(parseStart(args), {
    ...context,
    forceColor: undefined,
    skipLogsLineQuestion: true,
    startFiles: testMode ? testModeStartFiles : realStartFiles,
  });
  return { code, lines: context.lines };
};

const writtenConfig = (dekit: ScriptedDekit, root: string) =>
  parseYaml(dekit.written.get(path.join(root, "dekit.yaml")) ?? "");

describe("a second start", () => {
  /** A ready task at `taskPath`, labelled `label`, with the keys of `spec`, as `dekit ls` gives it */
  const readyTask = (taskPath: string, label: string, spec: Record<string, unknown>) => ({
    path: taskPath,
    state: "ready",
    live: true,
    spec: { label, ...spec },
  });
  /** A runner in `root` that runs `tasks` */
  const runnerWith = (root: string, ...tasks: object[]) => {
    fs.writeFileSync(path.join(root, "dekit.yaml"), "tasks: {}\n");
    return scriptedDekit({
      read: (command) => (command === "ls --json" ? lsJson(...tasks) : statusJson(true)),
    });
  };
  /** A runner that runs `web` as `echo 1`, with the other keys of `spec` */
  const runningWeb = (cwd: string, root: string, spec: Record<string, unknown> = {}) =>
    runnerWith(root, readyTask("web", "web", { cmd: "echo 1", cwd, ...spec }));

  it("asks the replace question for another --ready, with the check in each command", async () => {
    const { cwd, root } = projectDir();
    // dekit gives back a port as a number
    const dekit = runningWeb(cwd, root, { ready: { tcp: 80 } });
    const { code, lines } = await start(cwd, ["-c", "echo 1", "web", "--ready", "tcp:81"], dekit, [
      true,
    ]);
    expect(lines[0]).toBe(
      'ask: web already runs "echo 1 --ready tcp:80" in this directory. ' +
        'Replace it with "echo 1 --ready tcp:81"? (y/N)',
    );
    expect(dekit.calls).toContain("restart web");
    expect(code).toBe(0);
  });

  it("asks the replace question for another --dep, with the tab name of each", async () => {
    const { cwd, root } = projectDir();
    const dekit = runningWeb(cwd, root);
    const { lines } = await start(
      cwd,
      ["-c", "echo db", "db", "-c", "echo 1", "web", "--dep", "db"],
      dekit,
      [true],
    );
    expect(lines[0]).toBe(
      'ask: web already runs "echo 1" in this directory. Replace it with "echo 1 --dep db"? (y/N)',
    );
  });

  describe("of a Compose service", () => {
    const services = { services: { db: {}, api: { depends_on: { db: {} } } } };
    /** A runner that runs the Compose service `db`, with the other keys of `spec` */
    const runningDb = (cwd: string, root: string, spec: Record<string, unknown> = {}) =>
      runnerWith(root, readyTask("db", "db", { cmd: composeCommand("db"), cwd, ...spec }));
    const startWithDocker = (cwd: string, args: string[], dekit: ScriptedDekit) =>
      withFakeDocker(services, (PATH) => {
        vi.stubEnv("PATH", PATH);
        return start(cwd, args, dekit, [true]);
      });
    const asks = (lines: string[]) => lines.filter((line) => line.startsWith("ask:"));

    it("asks nothing when a process now waits on it, which gives it its own check", async () => {
      const { cwd, root } = projectDir();
      const { lines } = await startWithDocker(cwd, ["-d", "db", "-d", "api"], runningDb(cwd, root));
      expect(asks(lines)).toEqual([]);
    });

    it("asks nothing when no process waits on it any more", async () => {
      const { cwd, root } = projectDir();
      const dekit = runningDb(cwd, root, {
        ready: { log: "Attaching to db-1" },
        tags: ["own-ready-check"],
      });
      const { lines } = await startWithDocker(cwd, ["-d", "db"], dekit);
      expect(asks(lines)).toEqual([]);
    });

    it("asks the replace question when a typed --ready equal to its own check is left out", async () => {
      const { cwd, root } = projectDir();
      const dekit = runningDb(cwd, root, { ready: { log: "Attaching to db-1" } });
      const { lines } = await startWithDocker(cwd, ["-d", "db"], dekit);
      expect(asks(lines)).toHaveLength(1);
    });

    it("tags its task when a process waits on it, so a later start knows the check", async () => {
      const { cwd, root } = projectDir();
      const dekit = scriptedDekit();
      await withFakeDocker(services, (PATH) => {
        vi.stubEnv("PATH", PATH);
        return start(cwd, ["-d", "db", "-d", "api"], dekit);
      });
      expect(writtenConfig(dekit, root).tasks.db.tags).toEqual(["own-ready-check"]);
      expect(writtenConfig(dekit, root).tasks.api.tags).toBeUndefined();
    });

    it("asks the replace question when a --ready typed before is left out", async () => {
      const { cwd, root } = projectDir();
      const dekit = runningDb(cwd, root, { ready: { tcp: 5432 } });
      const { lines } = await startWithDocker(cwd, ["-d", "db"], dekit);
      expect(asks(lines)).toHaveLength(1);
      expect(asks(lines)[0]).toContain("--ready tcp:5432");
    });

    it("asks the replace question for a typed --ready", async () => {
      const { cwd, root } = projectDir();
      const dekit = runningDb(cwd, root);
      const { lines } = await startWithDocker(cwd, ["-d", "db", "--ready", "tcp:5432"], dekit);
      expect(asks(lines)).toHaveLength(1);
      expect(asks(lines)[0]).toContain("--ready tcp:5432");
    });
  });

  it("asks nothing for the same --ready and --dep", async () => {
    const { cwd, root } = projectDir();
    const dekit = runningWeb(cwd, root, { ready: { tcp: 80 }, deps: ["db"] });
    const { code, lines } = await start(
      cwd,
      ["-c", "echo db", "db", "-c", "echo 1", "web", "--ready", "tcp:80", "--dep", "db"],
      dekit,
    );
    expect(lines.filter((line) => line.startsWith("ask:"))).toEqual([]);
    expect(dekit.calls).not.toContain("restart web");
    expect(code).toBe(0);
  });

  it("asks nothing for the same tcp: check, and names it as typed in the replace question", async () => {
    const { cwd, root } = projectDir();
    // As `dekit ls` gives the check of a start by another installation of muxa
    const cmd = ["/old/node", "/old/muxa/dist/index.js", "--tcp-ready-check", "80"];
    const asksFor = async (check: string) => {
      const dekit = runningWeb(cwd, root, { ready: { cmd } });
      const { lines } = await start(cwd, ["-c", "echo 1", "web", "--ready", check], dekit, [false]);
      return lines.filter((line) => line.startsWith("ask:"));
    };
    expect(await asksFor("tcp:80")).toEqual([]);
    expect((await asksFor("tcp:81"))[0]).toBe(
      'ask: web already runs "echo 1 --ready tcp:80" in this directory. ' +
        'Replace it with "echo 1 --ready tcp:81"? (y/N)',
    );
  });

  it("asks nothing for the same cmd: check with quotes, which dekit runs through sh -c", async () => {
    const { cwd, root } = projectDir();
    const dekit = runningWeb(cwd, root, { ready: { cmd: ["sh", "-c", "test -n 'a b'"] } });
    const { lines } = await start(
      cwd,
      ["-c", "echo 1", "web", "--ready", "cmd:test -n 'a b'"],
      dekit,
    );
    expect(lines.filter((line) => line.startsWith("ask:"))).toEqual([]);
  });

  it("names a cmd: check with a shell's syntax as typed in the replace question", async () => {
    const { cwd, root } = projectDir();
    const dekit = runningWeb(cwd, root, { ready: { cmd: "pg_isready" } });
    const { lines } = await start(
      cwd,
      ["-c", "echo 1", "web", "--ready", "cmd:pg_isready | grep ok"],
      dekit,
      [false],
    );
    expect(lines[0]).toBe(
      'ask: web already runs "echo 1 --ready cmd:pg_isready" in this directory. ' +
        'Replace it with "echo 1 --ready cmd:pg_isready | grep ok"? (y/N)',
    );
  });

  it("restarts a process of the same name with another command after a yes", async () => {
    const { cwd, root } = projectDir();
    const dekit = runningWeb(cwd, root);
    const { code, lines } = await start(cwd, ["-c", "echo 2", "web"], dekit, [true]);
    expect(lines[0]).toBe(
      'ask: web already runs "echo 1" in this directory. Replace it with "echo 2"? (y/N)',
    );
    expect(dekit.calls).toContain("restart web");
    expect(dekit.calls).not.toContain("up");
    expect(code).toBe(0);
  });

  it("exits with code 1 and starts nothing after a no", async () => {
    const { cwd, root } = projectDir();
    const dekit = runningWeb(cwd, root);
    const { code } = await start(cwd, ["-c", "echo 2", "web"], dekit, [false]);
    expect(code).toBe(1);
    expect(dekit.calls).toEqual(["ls --json"]);
    expect(dekit.written.size).toBe(0);
  });

  describe("beside a running process whose log file a new name would share", () => {
    const platform = process.platform;
    const onPlatform = (value: NodeJS.Platform) =>
      Object.defineProperty(process, "platform", { value, configurable: true });
    afterEach(() => onPlatform(platform));

    /** A runner that runs `name` as `echo 1`, at the task path dekit gave it */
    const running = (cwd: string, root: string, name: string) => {
      fs.writeFileSync(path.join(root, "dekit.yaml"), "tasks: {}\n");
      return scriptedDekit({
        read: (command) =>
          command === "ls --json"
            ? lsJson({
                path: name,
                state: "ready",
                live: true,
                spec: { label: name, cmd: "echo 1", cwd, log: { file: `${name}.log` } },
              })
            : statusJson(true),
      });
    };

    /** The log file of each task of the written dekit.yaml */
    const logFiles = (dekit: ScriptedDekit, root: string) =>
      Object.values(
        writtenConfig(dekit, root).tasks as Record<string, { log: { file: string } }>,
      ).map(({ log }) => path.basename(log.file));

    it("gives a new name that differs only in case its own log file on macOS", async () => {
      onPlatform("darwin");
      const { cwd, root } = projectDir();
      const dekit = running(cwd, root, "Web");
      const { code, lines } = await start(cwd, ["-c", "echo 2", "web"], dekit);
      expect(lines.filter((line) => line.startsWith("ask:"))).toEqual([]);
      const files = logFiles(dekit, root);
      expect(files).toHaveLength(2);
      expect(new Set(files.map((file) => file.toLowerCase())).size).toBe(2);
      expect(code).toBe(0);
    });

    it("starts a new name with a leading dot as a second task with its own log file", async () => {
      const { cwd, root } = projectDir();
      const dekit = running(cwd, root, "web");
      const { code, lines } = await start(cwd, ["-c", "echo 1", ".web"], dekit);
      expect(lines.filter((line) => line.startsWith("ask:"))).toEqual([]);
      const files = logFiles(dekit, root);
      expect(files).toHaveLength(2);
      expect(new Set(files).size).toBe(2);
      expect(dekit.calls.some((call) => /^start web-\w+$/.test(call))).toBe(true);
      expect(code).toBe(0);
    });

    it("joins the running process that a name as typed starts again", async () => {
      onPlatform("darwin");
      const { cwd, root } = projectDir();
      const dekit = running(cwd, root, "Web");
      const { code } = await start(cwd, ["-c", "echo 1", "Web"], dekit);
      expect(Object.keys(writtenConfig(dekit, root).tasks)).toEqual(["Web"]);
      expect(dekit.calls.filter((call) => /^(start|restart) /.test(call))).toEqual([]);
      expect(code).toBe(0);
    });
  });
});

describe("a start after Save and quit", () => {
  it("opens a run in the log file of each saved process, and keeps the file under the size limits", async () => {
    const { cwd, root } = projectDir();
    fs.writeFileSync(path.join(root, "dekit.yaml"), "tasks: {}\n");
    const logFile = (name: string) => path.join(cwd, ".muxa", "logs", `${name}.log`);
    const dekit = scriptedDekit({
      read: (command) => {
        if (command !== "ls --json") return statusJson(false);
        if (!dekit.calls.includes("runner start")) return undefined;
        const spec = { label: "api", cmd: "echo 1", cwd, log: { file: logFile("api") } };
        return lsJson({ path: "api", state: "idle", spec });
      },
    });
    const { code } = await start(cwd, ["-c", "echo 2", "web"], dekit);
    expect(code).toBe(0);
    for (const name of ["web", "api"]) {
      expect(fs.readFileSync(logFile(name), "utf8")).toMatch(/^=== muxa started .* ===\n$/);
    }
    const { logFiles } = JSON.parse(fs.readFileSync(path.join(root, "muxad.json"), "utf8"));
    expect(logFiles).toEqual([logFile("web"), logFile("api")]);
  });

  it("starts and warns when the log file of a saved process cannot be opened", async () => {
    const { cwd, root, logDir, dekit } = savedDir([{ label: "api", taskPath: "api" }]);
    fs.mkdirSync(path.join(logDir, "api.log"), { recursive: true });
    const { code, lines } = await start(cwd, ["-c", "echo 2", "web"], dekit);
    expect(code).toBe(0);
    expect(lines).toEqual([
      expect.stringMatching(/^error: Warning: muxa cannot write log files in \.muxa\/logs: EISDIR/),
    ]);
    const { logFiles } = JSON.parse(fs.readFileSync(path.join(root, "muxad.json"), "utf8"));
    expect(logFiles).toEqual([path.join(logDir, "web.log")]);
  });

  it("opens no log file of a saved process after a yes to start without log files", async () => {
    const { cwd, logDir, dekit } = savedDir([{ label: "api", taskPath: "api" }]);
    breakLogDir(logDir);
    const { code, lines } = await start(cwd, ["-c", "echo 2", "web"], dekit, [true]);
    expect(code).toBe(0);
    expect(lines).toEqual([
      expect.stringMatching(/^error: Warning: muxa cannot write log files in/),
      "ask: Continue without log files? (y/N)",
    ]);
    expect(dekit.calls).toContain("up");
  });

  /** A directory where Save and quit kept a process of each name, at the task path of the same index */
  const savedDir = (saved: { label: string; taskPath: string }[]) => {
    const { cwd, root } = projectDir();
    const logDir = path.join(cwd, ".muxa", "logs");
    const tasks = saved.map(({ label, taskPath }) => ({
      path: taskPath,
      state: "idle",
      spec: { label, cmd: "echo 1", cwd, log: { file: path.join(logDir, `${taskPath}.log`) } },
    }));
    const byPath = Object.fromEntries(tasks.map((task) => [task.path, task.spec]));
    fs.writeFileSync(path.join(root, "dekit.yaml"), JSON.stringify({ tasks: byPath }));
    const dekit = scriptedDekit({
      read: (command) => {
        if (command !== "ls --json") return statusJson(false);
        return dekit.calls.includes("runner start") ? lsJson(...tasks) : undefined;
      },
    });
    return { cwd, root, logDir, dekit };
  };

  it("gives a new name that would share the task path of a saved process its own", async () => {
    const { cwd, root, dekit } = savedDir([{ label: "a b", taskPath: "a_b" }]);
    await start(cwd, ["-c", "echo 2", "a/b"], dekit);
    const tasks = writtenConfig(dekit, root).tasks as Record<string, { label: string }>;
    expect(Object.values(tasks).map(({ label }) => label)).toEqual(["a b", "a/b"]);
    expect(tasks.a_b?.label).toBe("a b");
  });

  it("keeps the log file of a process listed beside a saved one of the same name", async () => {
    const { cwd, logDir, dekit } = savedDir([
      { label: "web", taskPath: "web" },
      { label: "web", taskPath: "web__2_" },
    ]);
    await start(cwd, ["-c", "echo 2", "web"], dekit);
    const listed = JSON.parse(fs.readFileSync(path.join(logDir, "processes.json"), "utf8"));
    expect(listed.map(({ file }: { file: string }) => file).sort()).toEqual([
      "web.log",
      "web__2_.log",
    ]);
  });
});

describe("a Log directory muxa cannot write", () => {
  const unwritable = () => {
    const dir = projectDir();
    fs.writeFileSync(path.join(dir.cwd, ".muxa", "logs"), "");
    return dir;
  };
  const stopped = () => scriptedDekit({ read: () => statusJson(false) });

  it("prints the warning before the question, and exits with code 1 after a no", async () => {
    const { cwd } = unwritable();
    const dekit = stopped();
    const { code, lines } = await start(cwd, ["-c", "echo 1", "web"], dekit, [false]);
    expect(lines[0]).toMatch(/^error: Warning: muxa cannot write log files in \.muxa\/logs: /u);
    expect(lines[1]).toBe("ask: Continue without log files? (y/N)");
    expect(code).toBe(1);
    expect(dekit.calls).toEqual([]);
  });

  it("starts with no log files and no muxad config after a yes", async () => {
    const { cwd, root } = unwritable();
    const dekit = stopped();
    const { code } = await start(cwd, ["-c", "echo 1", "web"], dekit, [true]);
    expect(code).toBe(0);
    expect(dekit.calls).toEqual([
      "runner start",
      "reload --yes",
      "up",
      "console",
      "runner status --json",
    ]);
    expect(writtenConfig(dekit, root).tasks.web.log).toBeUndefined();
  });
});

describe("after the screen closes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A runner whose muxad runs while the screen is open, and gets `during` done to it */
  const withMuxad = (root: string, during: (runner: FakeRunner) => void) =>
    scriptedDekit({
      read: () => statusJson(false),
      onAttach: () => {
        const runner = fakeRunner();
        runMuxad(root, runner);
        during(runner);
        vi.advanceTimersByTime(1000);
      },
    });

  it.each([
    [exitedTask("web", 3), "web exited with code 3, so muxa stopped every process.", 3],
    [exitedTask("web", null, 9), "web stopped on SIGKILL, so muxa stopped every process.", 137],
    [exitedTask("web", null, 99), "web stopped on signal 99, so muxa stopped every process.", 227],
  ])(
    "with -k, reports the process that ended and exits with its code",
    async (task, message, exitCode) => {
      const { cwd, root } = projectDir();
      const dekit = withMuxad(root, (runner) => runner.send(task));
      const { code, lines } = await start(cwd, ["-k", "-c", "exit 3", "web"], dekit);
      expect(lines).toEqual([`log: ${message}`]);
      expect(code).toBe(exitCode);
    },
  );

  it("exits with a shell's exit code when the screen ends on a signal", async () => {
    const { cwd } = projectDir();
    const dekit = scriptedDekit({
      read: () => statusJson(false),
      exit: { code: null, signal: "SIGTERM" },
    });
    const { code } = await start(cwd, ["-c", "echo 1", "web"], dekit);
    expect(code).toBe(143);
  });

  it("exits with code 1 and the reason when the screen does not open, and leaves no screen record", async () => {
    const { cwd, root } = projectDir();
    const dekit = scriptedDekit({ read: () => statusJson(false) });
    dekit.attach = () => Promise.reject(new Error("spawn EACCES"));
    const { code, lines } = await start(cwd, ["-c", "echo 1", "web"], dekit);
    expect(code).toBe(1);
    expect(lines).toEqual(["error: Failed to start dekit: spawn EACCES"]);
    expect(fs.existsSync(path.join(root, "screens", String(process.pid)))).toBe(false);
  });

  it("warns with dekit's error when the processes cannot be stopped", async () => {
    const { cwd } = projectDir();
    const dekit = scriptedDekit({
      read: () => statusJson(true),
      fail: (command) => (command === "runner stop" ? "socket closed" : undefined),
    });
    const { lines } = await start(cwd, ["-c", "echo 1", "web"], dekit);
    expect(lines).toEqual([
      expect.stringMatching(/^error: Warning: dekit .*failed: socket closed$/),
    ]);
  });

  it("with -k, warns when muxad cannot watch the processes", async () => {
    const { cwd, root } = projectDir();
    const dekit = withMuxad(root, (runner) => runner.refuse("bye"));
    const { lines } = await start(cwd, ["-k", "-c", "echo 1", "web"], dekit);
    expect(lines).toEqual(["error: Warning: muxa -k cannot watch the processes: bye"]);
  });

  it("warns with the log-limits error muxad found during the run", async () => {
    const { cwd, root } = projectDir();
    const logDir = path.join(cwd, ".muxa", "logs");
    const dekit = withMuxad(root, () => breakLogDir(logDir));
    const { code, lines } = await start(cwd, ["-c", "echo 1", "web"], dekit);
    expect(lines).toEqual([
      expect.stringMatching(
        /^error: Warning: muxa cannot keep the log files in \.muxa\/logs under their size limits: /u,
      ),
    ]);
    expect(code).toBe(0);
  });
});

describe("the screen record", () => {
  const screenFile = (root: string) => path.join(root, "screens", String(process.pid));

  it("names the screen's muxa while the screen is open, and is gone after Detach", async () => {
    const { cwd, root } = projectDir();
    let whileOpen = false;
    const dekit = scriptedDekit({
      read: (command) => (command === "ls --json" ? lsJson() : statusJson(false)),
      onAttach: () => {
        whileOpen = fs.existsSync(screenFile(root));
      },
    });
    await start(cwd, ["-c", "echo 1", "web"], dekit);
    expect(whileOpen).toBe(true);
    expect(fs.existsSync(screenFile(root))).toBe(false);
  });

  it("is gone after a start that fails before the screen opens", async () => {
    const { cwd, root } = projectDir();
    const dekit = scriptedDekit({
      read: () => statusJson(false),
      fail: (command) => (command === "up" ? "the runner cannot start" : undefined),
    });
    await expect(start(cwd, ["-c", "echo 1", "web"], dekit)).rejects.toThrow();
    expect(fs.existsSync(screenFile(root))).toBe(false);
  });
});

describe("test mode", () => {
  it("writes nothing in the runner root, so no muxad hears of the start", async () => {
    const { cwd, root } = projectDir();
    const dekit = scriptedDekit({ read: () => statusJson(false) });
    await start(cwd, ["-k", "-c", "echo 1", "web"], dekit, [], true);
    expect(fs.readdirSync(root)).toEqual([]);
    expect(dekit.calls).toEqual([
      "runner start",
      "reload --yes",
      "up",
      "console",
      "runner status --json",
    ]);
  });
});

describe("a change of the process list title", () => {
  it("stops the runner under the old title before muxa rotates the log files it writes", async () => {
    const cwd = createRootDir({ muxa: { logs: { maxSizePerProcess: "2KB" } } });
    fs.mkdirSync(path.join(cwd, ".muxa", "runners", "old"), { recursive: true });
    fs.writeFileSync(path.join(cwd, ".muxa", "runners", "old", "dekit.yaml"), "tasks: {}\n");
    const log = path.join(cwd, ".muxa", "logs", "web.log");
    fs.mkdirSync(path.dirname(log));
    fs.writeFileSync(log, "x".repeat(2048));
    const sizesAtStop: number[] = [];
    const dekit = scriptedDekit({
      read: (command) => (command === "runner status --json" ? statusJson(true) : undefined),
      fail: (command) => {
        if (command === "runner stop") sizesAtStop.push(fs.statSync(log).size);
        return undefined;
      },
    });
    await start(cwd, ["-c", "echo 1", "web"], dekit);
    expect(sizesAtStop[0]).toBeGreaterThanOrEqual(2048);
    expect(fs.statSync(log).size).toBe(0);
  });
});

describe("two processes with one name", () => {
  it("asks whether to continue, and exits with code 1 after a no", async () => {
    const { cwd } = projectDir();
    const dekit = scriptedDekit();
    const { code, lines } = await start(
      cwd,
      ["-c", "echo 1", "web", "-c", "echo 2", "web"],
      dekit,
      [false],
    );
    expect(lines).toEqual([
      "error: Warning: Duplicate tab name detected: web",
      "ask: Continue with duplicate names? (y/N)",
    ]);
    expect(code).toBe(1);
    expect(dekit.calls).toEqual([]);
  });

  it("asks when a name equals the command of a process with no name", async () => {
    const { cwd } = projectDir();
    const dekit = scriptedDekit();
    const { code, lines } = await start(
      cwd,
      ["-c", "npm test", "-c", "echo hi", "npm test"],
      dekit,
      [false],
    );
    expect(lines).toEqual([
      "error: Warning: Duplicate tab name detected: npm test",
      "ask: Continue with duplicate names? (y/N)",
    ]);
    expect(code).toBe(1);
  });

  it("asks nothing for two commands with no name, which dekit numbers", async () => {
    const { cwd } = projectDir();
    const { lines } = await start(cwd, ["npm test", "npm test"], scriptedDekit());
    expect(lines.filter((line) => line.startsWith("ask:"))).toEqual([]);
  });
});

describe("a start with no terminal on its input", () => {
  it("stops on Stdin is not a tty before dekit starts or writes anything", async () => {
    const { cwd } = projectDir();
    const dekit = scriptedDekit();
    const context = recordedContext(cwd, { dekit, interactive: false, testMode: false });
    await expect(
      runStart(parseStart(["-c", "sleep 30", "nap"]), {
        ...context,
        forceColor: undefined,
        skipLogsLineQuestion: true,
        startFiles: realStartFiles,
      }),
    ).rejects.toThrow("Stdin is not a tty.");
    expect(dekit.calls).toEqual([]);
    expect(dekit.written.size).toBe(0);
    expect(context.lines).toEqual([]);
  });
});
