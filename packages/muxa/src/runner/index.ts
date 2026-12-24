import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { dekitBinaryPath } from "../dekit";
import { type DirLayout, ensureMuxaDir } from "../dir-layout";
import { type ReadyCheck, readyCheckText } from "../parser";
import type { NamedProcess, Process } from "../processes";
import { type DekitCommand, dekitCommand, sameDekitCommand, typedCommand } from "../shell";
import { tcpReadyCheck, typedTcpCheck } from "../tcp-ready";
import { debugLog, formatError, shellExitCode } from "../utils";
import { watchRunnerTasks } from "./events";

/** The tag of an added dependency's task, so muxa names it without the ` *` of its tab */
const ADDED_DEPENDENCY_TAG = "added-dependency";

/** The tag of a task whose `ready` is its Compose service's own check (ADR 0013) */
const OWN_READY_CHECK_TAG = "own-ready-check";

/** The exit status of a dekit command whose `--wait-timeout` passed */
const WAIT_TIMEOUT_STATUS = 124;

/** The tab name of an added dependency ends with it */
const ADDED_SUFFIX = " *";

/** A task of dekit.yaml, with the keys muxa writes */
export interface DekitTask {
  label: string;
  cmd: DekitCommand;
  cwd: string;
  autostart: true;
  log?: { file: string; mode: "append" };
  /** The task paths that must be ready, or done for a job, before it starts */
  deps?: string[];
  ready?: ReadyCheck;
  tags?: string[];
  type?: "job";
}

/** A command of dekit's hooks, as `dekit help config/hooks` lists them */
type DekitHookCommand =
  | { command: "batch"; commands: DekitHookCommand[] }
  | { command: "remove"; target: string }
  | {
      command: "add";
      target: string;
      spec: { cmd: string[]; cwd: string; env: Record<string, string> };
    };

export interface DekitConfig {
  defaults: { env: Record<string, string>; mouse_scroll_speed?: number };
  tasks: Record<string, DekitTask>;
  on_init?: DekitHookCommand;
}

/** How dekit starts muxad: muxa's own program, in the runner root */
interface MuxadTask {
  cmd: string[];
  cwd: string;
}

/** Set on muxad's task, so muxa's program runs as muxad and no first word is reserved for it */
export const MUXAD_ENV = "MUXA_MUXAD";

/** In a space of its own, which dekit's screen and a plain `dekit ls` leave out */
const MUXAD_TASK = "@muxa/muxad";

/** What a dekit command returned */
export interface DekitResult {
  status: number | null;
  stdout: string;
  stderr: string;
  /** Why the command did not start */
  error?: Error;
}

/**
 * How the Runner reaches dekit. The real one runs the dekit binary; test mode prints each command
 * that changes something; unit tests answer from a script.
 */
export interface Dekit {
  /** A command that only reads */
  read(args: string[]): DekitResult;
  /** A command that changes the runner */
  run(args: string[]): DekitResult;
  /** A command that changes the runner, with no wait for it; `detached` gives it a process group of its own */
  spawn(args: string[], options?: { detached?: boolean }): void;
  /** The console on this terminal, until it closes */
  attach(args: string[]): Promise<DekitExit>;
  /** dekit.yaml, for the processes of the layout's directory */
  writeConfig(file: string, yaml: string, layout: DirLayout): void;
}

/** How dekit's console ended: its exit code, or the signal that stopped it */
export interface DekitExit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

export function realDekit(binaryPath: () => string = dekitBinaryPath): Dekit {
  // At the first call, so a command that never reaches dekit runs where dekit has no binary
  let found: string | undefined;
  const binary = () => {
    found ??= binaryPath();
    return found;
  };
  const result = (args: string[]): DekitResult => {
    const { status, stdout, stderr, error } = spawnSync(binary(), args, { encoding: "utf8" });
    return { status, stdout: stdout ?? "", stderr: stderr ?? "", ...(error && { error }) };
  };
  return {
    read: result,
    run: result,
    spawn(args, { detached = false } = {}) {
      const child = spawn(binary(), args, { stdio: "ignore", detached });
      if (detached) child.unref();
    },
    attach: (args) =>
      new Promise((resolve, reject) => {
        const child = spawn(binary(), args, { stdio: "inherit" });
        child.on("error", reject);
        child.on("exit", (code, signal) => resolve({ code, signal }));
      }),
    writeConfig(file, yaml, layout) {
      ensureMuxaDir(layout);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, yaml);
    },
  };
}

/** Why a dekit command failed */
const failureOf = ({ error, stderr, stdout }: DekitResult) =>
  error?.message ?? (stderr || stdout).trim();

/** A dekit command line as muxa prints it */
export const dekitCommandLine = (args: string[]) =>
  `dekit ${args.map((arg) => `'${arg}'`).join(" ")}`;

/** The arguments of `runner stop` for the runner of `root` */
export const stopRunner = (root: string) => ["-C", root, "runner", "stop"];

/** A task state, as `dekit help cli/ls` lists them */
export type TaskState =
  | "idle"
  | "starting"
  | "running"
  | "ready"
  | "stopping"
  | "backoff"
  | "done"
  | "exited";

/** A task as `dekit ls --json` and the runner's `watch` events give it */
export interface DekitTaskState {
  path: string;
  state: TaskState;
  /** While dekit runs the task, or keeps it running, with no one acting */
  live?: boolean;
  /** dekit gives keys DekitTask leaves out too, such as `log.enabled` */
  spec: Partial<DekitTask>;
  /** From the last run of a task that is `done`, `exited`, or in `backoff` */
  exit_code?: number | null;
  signal?: number | null;
}

/** A process of a runner */
export interface RunnerProcess {
  taskPath: string;
  /** The name as typed, which the tab shows */
  name: string;
  /** dekit runs it, or keeps it running, with no one acting: it waits on a dependency, or it restarts */
  live: boolean;
  state: TaskState;
  /** The task paths that must be ready before it starts */
  deps?: string[];
  /** Set when it exited by itself: a stop that muxa or the user asked for leaves it idle */
  exit?: { code: number | null; signal: number | null };
}

/** The name as typed of the task at `taskPath` */
function nameOf(taskPath: string, { label = taskPath, tags }: Partial<DekitTask>): string {
  return tags?.includes(ADDED_DEPENDENCY_TAG) && label.endsWith(ADDED_SUFFIX)
    ? label.slice(0, -ADDED_SUFFIX.length)
    : label;
}

function processOf(task: DekitTaskState): RunnerProcess {
  return {
    taskPath: task.path,
    name: nameOf(task.path, task.spec),
    live: task.live === true,
    state: task.state,
    ...(task.spec.deps?.length && { deps: task.spec.deps }),
    ...(task.state === "exited" && {
      exit: { code: task.exit_code ?? null, signal: task.signal ?? null },
    }),
  };
}

/** A process whose task in the runner runs another command */
export interface TaskChange {
  taskPath: string;
  label: string;
  /**
   * The commands as the user typed them, without the `sh -c` that muxa wraps them in, with the
   * `--ready` and `--dep` flags that differ
   */
  current: string;
  next: string;
}

/**
 * What a start does, from one `dekit ls` read. None of it depends on the replace question's
 * answers: a No exits, and a Yes restarts every changed process.
 */
export interface StartPlan {
  /** The runner answers `dekit ls`, so the start joins it (ADR 0010) */
  joins: boolean;
  /** For the replace question; a Yes restarts each */
  changed: TaskChange[];
  /**
   * The processes of this start that start or restart, which get a Start line: each of them, when
   * the start does not join. The saved processes are not known yet
   */
  started: Process[];
  /** The task paths that exited before this start and do not start again, which `-k` leaves out */
  endedBefore: string[];
  processes: Process[];
  /** The runner's tasks as the read found them, which the start keeps in dekit.yaml */
  runnerTasks: DekitTaskState[];
}

export interface StartOptions {
  layout: DirLayout;
  /** The log file of a task path, or undefined when muxa writes no log files */
  logFileOf?: (taskPath: string) => string;
  /** The variables of every process */
  env: Record<string, string>;
  mouseScrollSpeed?: number;
  /** Gets the saved processes with a log file that this start does not name, before they start */
  onSaved?: (saved: NamedProcess[]) => void;
}

/** What is left after the screen closed */
export interface AttachResult {
  /** dekit's exit code, as a shell reports it */
  code: number;
  /** The names of the processes that run on after Detach */
  leftRunning: string[];
  /** Why the runner did not stop */
  stopError?: string;
}

export type ControlVerb = "restart" | "stop" | "start";

/** dekit's runner of one root: every process of one directory under one title (ADR 0010) */
export interface Runner {
  readonly root: string;
  /** In the order of its screen, or undefined when it does not run */
  processes(): RunnerProcess[] | undefined;
  runs(): boolean;
  /**
   * Sort the processes against the runner's tasks: the same command runs on, or starts again when
   * it ended. `processesBeside` names the processes of this start beside the ones that run, or
   * beside the ones of the last start, which can be saved.
   */
  plan(processesBeside: (others: NamedProcess[]) => Process[], cwd: string): StartPlan;
  /**
   * Stop each runner of the directory under another title: a change of the title moves the root,
   * and the runner under the old one would keep running the same processes
   */
  stopOtherTitles(): void;
  /** Write dekit.yaml, then start the plan's processes and the saved ones */
  start(plan: StartPlan, options: StartOptions): void;
  /** Open the console; once it closes, stop the runner unless Detach left processes running */
  attach(): Promise<AttachResult>;
  /** Restart or start the task, with no wait */
  control(verb: Exclude<ControlVerb, "stop">, taskPath: string): void;
  /**
   * Stop the task and wait until it is down, up to `limitMs`: `needed` when a task that runs needs
   * it, so it starts again at once, and `late` at the limit
   */
  stopAndWait(taskPath: string, limitMs: number): "down" | "needed" | "late";
  /** Stop the runner in a process group of its own, with no wait */
  stop(): void;
  /** Report the processes at each change, until the returned call ends the watch */
  watch(handlers: RunnerWatchHandlers): () => void;
}

export interface RunnerWatchHandlers {
  /** Every process of the runner, each time one changes */
  onChange(processes: RunnerProcess[]): void;
  /** The runner refused the watch, so no change comes again */
  onError(message: string): void;
}

/** The runner of the layout's processes under `title` */
export function openRunner(layout: DirLayout, title: string, dekit: Dekit): Runner {
  return runnerAt(path.join(layout.runnersDir, dirName(title)), dekit);
}

/** The runner of every muxa that started in the layout's directory, under any title */
export function dirRunners(layout: DirLayout, dekit?: Dekit): Runner[] {
  return runnersIn(layout.runnersDir, dekit);
}

/** The runners whose roots are in `parent`: its directories with a dekit.yaml */
export function runnersIn(parent: string, dekit?: Dekit): Runner[] {
  return rootsIn(parent).map((root) => runnerAt(root, dekit));
}

export function runnerAt(root: string, dekit: Dekit = realDekit()): Runner {
  const configFile = path.join(root, "dekit.yaml");
  const readTasks = (): DekitTaskState[] | undefined => {
    // Without the file, no muxa started a runner here, and dekit need not be asked
    if (!fs.existsSync(configFile)) return undefined;
    const result = dekit.read(["-C", root, "ls", "--json"]);
    if (result.status !== 0) return undefined;
    try {
      return (JSON.parse(result.stdout) as { tasks: DekitTaskState[] }).tasks;
    } catch {
      return undefined;
    }
  };
  /** The processes that the last start wrote into dekit.yaml, or none when it is missing or broken */
  const lastProcesses = (): NamedProcess[] => {
    try {
      const { tasks } = parseYaml(fs.readFileSync(configFile, "utf8")) as Pick<
        DekitConfig,
        "tasks"
      >;
      return Object.entries(tasks).map(([taskPath, task]) => ({
        name: nameOf(taskPath, task),
        taskPath,
      }));
    } catch {
      return [];
    }
  };
  const status = (): { status?: unknown; socket?: string } | undefined => {
    const result = dekit.read(["-C", root, "runner", "status", "--json"]);
    if (result.status !== 0) return undefined;
    try {
      return JSON.parse(result.stdout) as { status?: unknown; socket?: string };
    } catch {
      return undefined;
    }
  };
  const runs = () => status()?.status === "running";

  // The screen hides what dekit prints, so muxa shows it only when a command fails
  const run = (args: string[]) => {
    const result = dekit.run(args);
    if (result.error) throw new Error(`muxa cannot start dekit: ${result.error.message}`);
    if (result.status !== 0) {
      throw new Error(`${dekitCommandLine(args)} failed: ${failureOf(result)}`);
    }
  };

  return {
    root,
    processes: () => readTasks()?.map(processOf),
    runs,

    plan(processesBeside, cwd) {
      const running = readTasks();
      // dekit tells which processes Save and quit kept only once the runner runs
      const processes = processesBeside(
        running?.filter((task) => !task.path.startsWith("@")).map(processOf) ?? lastProcesses(),
      );
      const plan: StartPlan = {
        joins: running !== undefined,
        changed: [],
        started: [],
        endedBefore: [],
        processes,
        runnerTasks: running ?? [],
      };
      const config = buildDekitConfig(processes, { cwd, env: {} });
      const runningNames = new Map(
        plan.runnerTasks.map((task) => [task.path, processOf(task).name]),
      );
      const nextNames = new Map(processes.map((process) => [process.taskPath, process.typed]));
      for (const process of processes) {
        const { taskPath } = process;
        const task = config.tasks[taskPath] as DekitTask;
        const runnerTask = running?.find(({ path: p }) => p === taskPath);
        const change =
          runnerTask &&
          taskChange(
            { spec: runnerTask.spec, names: runningNames },
            { spec: task, names: nextNames },
          );
        if (change) {
          plan.changed.push({ taskPath, label: task.label, ...change });
        } else if (runnerTask?.live) continue;
        plan.started.push(process);
      }
      const started = new Set(plan.started.map(({ taskPath }) => taskPath));
      plan.endedBefore = plan.runnerTasks
        .filter((task) => processOf(task).exit && !started.has(task.path))
        .map((task) => task.path);
      return plan;
    },

    stopOtherTitles() {
      for (const other of runnersIn(path.dirname(root), dekit)) {
        if (other.root !== root && other.runs()) run(stopRunner(other.root));
      }
    },

    start(plan, options) {
      const { layout, onSaved, ...rest } = options;
      const config = buildDekitConfig(plan.processes, {
        ...rest,
        cwd: layout.cwd,
        // Also with no log files, so a later start with -k finds muxad in the runner
        muxad: { cmd: muxaProgram(), cwd: root },
      });
      const change = (...command: string[]) => {
        const args = ["-C", root, ...command];
        debugLog(`Executing: ${dekitCommandLine(args)}`);
        run(args);
      };
      const write = () => dekit.writeConfig(configFile, toYaml(config), layout);

      if (plan.joins) {
        config.tasks = mergeTasks(plan.runnerTasks, config.tasks);
        write();
        change("reload", "--yes");
        // `up` would start again a process of an earlier start that ended, and a reload adds a new one idle
        const restarts = new Set(plan.changed.map(({ taskPath }) => taskPath));
        for (const { taskPath } of plan.started) {
          if (!restarts.has(taskPath)) change("start", taskPath);
        }
        for (const taskPath of restarts) change("restart", taskPath);
        return;
      }

      write();
      // After Save and quit, dekit brings the saved tasks back idle and leaves dekit.yaml unread
      change("runner", "start");
      const held = readTasks() ?? [];
      const saved = held.filter((task) => !(task.path in config.tasks));
      if (saved.length > 0) {
        // The reload removes an idle task that dekit.yaml lacks
        config.tasks = mergeTasks(held, config.tasks);
        write();
        onSaved?.(saved.filter((task) => task.spec.log).map(processOf));
      }
      // Before `up`, because a process that runs keeps its old command until a restart
      change("reload", "--yes");
      change("up");
    },

    async attach() {
      let stopOnExit = false;
      // A closed terminal sends SIGHUP; without a handler muxa dies before it stops the runner.
      // dekit's screen resets the terminal when its runner stops, but not when it gets SIGTERM, which
      // leaves mouse tracking on in the shell
      const onSignal = () => {
        if (stopOnExit) return;
        stopOnExit = true;
        dekit.spawn(stopRunner(root));
      };
      const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
      for (const signal of signals) process.on(signal, onSignal);
      try {
        // With no command, dekit opens the console of this project's runner
        const hadRoot = fs.existsSync(root);
        const { code, signal } = await dekit.attach(["-C", root]);
        const result: AttachResult = {
          code: shellExitCode(code, signal && os.constants.signals[signal]),
          leftRunning: [],
        };
        try {
          // A root deleted while the console ran fails every dekit command
          if (hadRoot) fs.mkdirSync(root, { recursive: true });
          // A runner that a quit choice stops takes no new client, so `dekit ls` waits for it to go and
          // fails; after Detach it answers
          const left = stopOnExit ? undefined : readTasks()?.filter((task) => task.live);
          if (left?.length) result.leftRunning = left.map((task) => processOf(task).name);
          else if (runs()) run(stopRunner(root));
        } catch (error) {
          // A quit choice can finish stopping the runner between the check and the stop
          if (runs()) result.stopError = formatError(error);
        }
        return result;
      } finally {
        for (const signal of signals) process.off(signal, onSignal);
      }
    },

    control(verb, taskPath) {
      const result = dekit.run(["-C", root, verb, taskPath]);
      if (result.error || result.status !== 0) {
        throw new Error(failureOf(result));
      }
    },

    stopAndWait(taskPath, limitMs) {
      const wait = ["--wait", "--wait-timeout", `${limitMs}ms`];
      const result = dekit.run(["-C", root, "stop", taskPath, ...wait]);
      if (!result.error && result.status === 0) return "down";
      if (result.status === WAIT_TIMEOUT_STATUS) return "late";
      // dekit fails the wait at once when a task that runs needs this one, which then runs on
      const live = readTasks()?.some((task) => task.path === taskPath && task.live);
      if (!result.error && live) return "needed";
      throw new Error(failureOf(result));
    },

    stop() {
      dekit.spawn(stopRunner(root), { detached: true });
    },

    watch(handlers) {
      return watchRunnerTasks(() => status()?.socket, {
        onChange(changed) {
          // Leaves out muxad's own task and any other in a space of its own
          handlers.onChange(changed.filter((task) => !task.path.startsWith("@")).map(processOf));
        },
        onError: handlers.onError,
      });
    },
  };
}

/**
 * The title with each character a directory name cannot hold, on any OS, turned into `_`. dekit names
 * the runner on its screen after the root's directory, so its name is the process list title.
 */
function dirName(title: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: a directory name cannot hold control characters
  const name = title.replace(/[/\\:*?"<>|\u0000-\u001f]/g, "_");
  return name === "" || name === "." || name === ".." ? "_" : name;
}

function rootsIn(parent: string): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(parent, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(parent, entry.name))
    .filter((dir) => fs.existsSync(path.join(dir, "dekit.yaml")));
}

/** How dekit starts muxa's own program */
const muxaProgram = () => [process.execPath, path.resolve(process.argv[1] as string)];

/**
 * The check as dekit.yaml has it. dekit runs a `cmd` one as it runs a task's `cmd`, with no shell.
 * A `tcp` one becomes a `cmd` that starts muxa's own program.
 */
function dekitReadyCheck(check: ReadyCheck): ReadyCheck {
  if ("tcp" in check) return tcpReadyCheck(muxaProgram(), check.tcp);
  return "cmd" in check && typeof check.cmd === "string" ? { cmd: dekitCommand(check.cmd) } : check;
}

/**
 * The dekit.yaml of the processes. `logFileOf` is undefined when muxa writes no log files.
 * With `muxad`, the runner adds muxad when it loads.
 */
function buildDekitConfig(
  processes: Process[],
  {
    cwd,
    logFileOf,
    env,
    mouseScrollSpeed,
    muxad,
  }: {
    cwd: string;
    logFileOf?: (taskPath: string) => string;
    env: Record<string, string>;
    mouseScrollSpeed?: number;
    muxad?: MuxadTask;
  },
): DekitConfig {
  const tasks = Object.fromEntries(
    processes.map((process): [string, DekitTask] => {
      const task: DekitTask = {
        label: `${process.typed}${process.added ? ADDED_SUFFIX : ""}`,
        cmd: dekitCommand(process.command),
        cwd: process.dir ?? cwd,
        autostart: true,
      };
      if (logFileOf) task.log = { file: logFileOf(process.taskPath), mode: "append" };
      if (process.deps.length) task.deps = process.deps;
      if (process.ready) task.ready = dekitReadyCheck(process.ready);
      const tags = [
        ...(process.added ? [ADDED_DEPENDENCY_TAG] : []),
        ...(process.ownReadyCheck ? [OWN_READY_CHECK_TAG] : []),
      ];
      if (tags.length) task.tags = tags;
      if (process.job) task.type = "job";
      return [process.taskPath, task];
    }),
  );
  return {
    defaults: {
      env,
      ...(mouseScrollSpeed === undefined ? {} : { mouse_scroll_speed: mouseScrollSpeed }),
    },
    tasks,
    ...(muxad && {
      // A config task path cannot hold `@`, and `dekit down` keeps the added task for the next load
      on_init: {
        command: "batch",
        commands: [
          { command: "remove", target: MUXAD_TASK },
          {
            command: "add",
            target: MUXAD_TASK,
            spec: { cmd: muxad.cmd, cwd: muxad.cwd, env: { [MUXAD_ENV]: "1" } },
          },
        ],
      },
    }),
  };
}

/**
 * The config as YAML. Each string is a JSON string, which YAML reads as a double-quoted scalar, so
 * no text in a name or a command can change the structure.
 */
function toYaml(config: DekitConfig): string {
  const lines: string[] = [];
  const write = (value: unknown, indent: string) => {
    for (const [key, child] of Object.entries(value as object)) {
      if (Array.isArray(child) && child.every((item) => typeof item === "object")) {
        lines.push(`${indent}${JSON.stringify(key)}:`);
        for (const item of child) {
          const first = lines.length;
          write(item, `${indent}    `);
          lines[first] = `${indent}  - ${lines[first]?.trimStart()}`;
        }
      } else if (Array.isArray(child)) {
        lines.push(
          `${indent}${JSON.stringify(key)}: [${child.map((item) => JSON.stringify(item)).join(", ")}]`,
        );
      } else if (typeof child === "object" && child !== null) {
        lines.push(
          `${indent}${JSON.stringify(key)}:${Object.keys(child).length === 0 ? " {}" : ""}`,
        );
        write(child, `${indent}  `);
      } else {
        lines.push(`${indent}${JSON.stringify(key)}: ${JSON.stringify(child)}`);
      }
    }
  };
  write(config, "");
  return `${lines.join("\n")}\n`;
}

/**
 * The tasks of the runner with `tasks` in place of the ones of the same path, then the new ones.
 * A task of an earlier start stays, so `dekit reload --yes` keeps it after it stopped too.
 */
function mergeTasks(
  running: DekitTaskState[],
  tasks: Record<string, DekitTask>,
): Record<string, DekitTask> {
  const merged = Object.fromEntries(
    running.map(({ path: taskPath, spec }): [string, DekitTask] => [
      taskPath,
      // The whole spec, so a key muxa never names stays across a reload
      tasks[taskPath] ?? {
        label: taskPath,
        cmd: [],
        cwd: "",
        ...spec,
        autostart: true,
        ...(spec.log && { log: { ...spec.log, mode: "append" } }),
      },
    ]),
  );
  return { ...merged, ...tasks };
}

/** A task of the runner or of this start, with the tab name of each task path its `deps` name */
interface TaskSide {
  spec: Partial<DekitTask>;
  names: Map<string, string>;
}

function flagsOf({ spec, names }: TaskSide): { ready: string; deps: string; depPaths: string } {
  // The order of `--dep` changes no start order
  const depPaths = [...(spec.deps ?? [])].sort();
  return {
    ready: spec.ready ? `--ready ${readyCheckText(typedTcpCheck(spec.ready))}` : "",
    // Two processes can share a tab name, so only the task paths tell their deps apart
    depPaths: depPaths.join("\n"),
    deps: depPaths.map((taskPath) => `--dep ${names.get(taskPath) ?? taskPath}`).join(" "),
  };
}

/**
 * The two commands of the replace question when `next` runs another command or directory, or
 * waits on other checks. Each shows the `--ready` and `--dep` flags that differ, so a change only
 * to them does not quote one command twice.
 */
function taskChange(
  current: TaskSide,
  next: TaskSide,
): Pick<TaskChange, "current" | "next"> | undefined {
  const was = flagsOf(current);
  const will = flagsOf(next);
  // dekit keeps a ready task ready under a new check, so muxa adding or dropping a Compose
  // service's own check needs no restart; a check typed before still counts
  const ownOrNone = ({ spec }: TaskSide, { ready }: ReturnType<typeof flagsOf>) =>
    ready === "" || spec.tags?.includes(OWN_READY_CHECK_TAG) === true;
  const onlyOwnCheck = ownOrNone(current, was) && ownOrNone(next, will);
  const readyDiffers = was.ready !== will.ready && !onlyOwnCheck;
  const depsDiffers = was.depPaths !== will.depPaths;
  if (
    sameDekitCommand(current.spec.cmd, next.spec.cmd) &&
    current.spec.cwd === next.spec.cwd &&
    !readyDiffers &&
    !depsDiffers
  ) {
    return undefined;
  }
  const typed = ({ spec }: TaskSide, flags: ReturnType<typeof flagsOf>) =>
    [typedCommand(spec.cmd), readyDiffers && flags.ready, depsDiffers && flags.deps]
      .filter(Boolean)
      .join(" ");
  return { current: typed(current, was), next: typed(next, will) };
}
