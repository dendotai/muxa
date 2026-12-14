import type { CommandContext } from "../command-context";
import { dirLayout } from "../dir-layout";
import {
  type ControlVerb,
  type Dekit,
  dirRunners,
  type Runner,
  type RunnerProcess,
  type TaskState,
} from "../runner";
import { formatError } from "../utils";
import { findProcess } from "./names";

const DONE: Record<ControlVerb, string> = {
  restart: "Restarted",
  stop: "Stopped",
  start: "Started",
};

/** How long a command waits for its process to reach the state */
const LIMIT_MS = 30_000;

/** dekit runs the command of this run: every start passes `starting`, and a job ends `done` */
const STARTED: TaskState[] = ["starting", "running", "ready", "done"];

/** No run goes on: `stopping` is left out, because a stop marks the process not live while it stops */
const DOWN: TaskState[] = ["idle", "exited", "done"];

/** What `controlProcess` needs of a runner */
export type ControlRunner = Pick<Runner, "watch" | "control">;

/**
 * Restart, stop, or start the process of this name in the runner of `cwd`, through dekit's command
 * of the same name (ADR 0010), and return muxa's exit code once the process is in that state. It
 * takes the names `muxa logs` takes.
 */
export async function controlProcess(
  { cwd, output, dekit }: CommandContext,
  verb: ControlVerb,
  name: string,
): Promise<number> {
  const match = findControlTarget(cwd, dekit, name);
  await controlAndWait(match.runner, verb, match.taskPath, {
    name,
    limitMs: LIMIT_MS,
    onWaiting: (deps) => output.log(`${name} waits for ${deps.join(", ")}`),
  });
  output.log(`${DONE[verb]} ${name}`);
  return 0;
}

/** The runner and task of the process of this name, from the names `muxa logs` takes */
export function findControlTarget(
  cwd: string,
  dekit: Dekit,
  name: string,
): { runner: Runner; taskPath: string } {
  const runners = dirRunners(dirLayout(cwd), dekit).flatMap((runner) => {
    const processes = runner.processes();
    return processes ? [{ runner, processes }] : [];
  });

  const matches = runners.flatMap(({ runner, processes }) => {
    const found = findProcess(processes, name);
    return found ? [{ runner, taskPath: found.taskPath }] : [];
  });

  const [match] = matches;
  if (!match) {
    const names = [
      ...new Set(runners.flatMap(({ processes }) => processes.map((process) => process.name))),
    ];
    throw new Error(
      `No muxa in this directory runs '${name}'. Start it with muxa first.` +
        (names.length > 0 ? `\nRunning processes: ${names.join(", ")}` : ""),
    );
  }
  if (matches.length > 1) {
    throw new Error(
      `'${name}' runs in ${matches.length} muxa sessions in this directory. Quit all but one, then run the command again.`,
    );
  }
  return match;
}

interface ControlWaitOptions {
  /** The name as typed, for the errors */
  name: string;
  limitMs: number;
  /** The names of the dependencies that hold the process back, once */
  onWaiting(deps: string[]): void;
}

/**
 * Send the command once the watch has the processes as they are, then resolve when the events show
 * the process in the verb's state. The watch starts first, because a process that exits at once
 * would otherwise leave no trace of its start.
 */
export function controlAndWait(
  runner: ControlRunner,
  verb: ControlVerb,
  taskPath: string,
  { name, limitMs, onWaiting }: ControlWaitOptions,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let sent = false;
    let wasStarted = false;
    let wentDown = false;
    let lastState: TaskState | undefined;
    let waitsFor: string[] | undefined;
    let close: (() => void) | undefined;
    let ended = false;

    const end = (error?: Error) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      close?.();
      if (error) reject(error);
      else resolve();
    };
    const unreachable = (detail?: string) =>
      new Error(`muxa cannot reach the muxa that runs '${name}'${detail ? `: ${detail}` : "."}`);

    const timer = setTimeout(() => {
      if (!sent) {
        end(unreachable());
        return;
      }
      const held = waitsFor ? `, because it waits for ${quoted(waitsFor)}` : "";
      end(new Error(`'${name}' did not ${verb} within ${limitMs / 1000} s${held}.`));
    }, limitMs);

    const onChange = (processes: RunnerProcess[]) => {
      const process = processes.find((each) => each.taskPath === taskPath);
      if (!sent) {
        if (!process) {
          end(new Error(`No muxa in this directory runs '${name}'. Start it with muxa first.`));
          return;
        }
        sent = true;
        wasStarted = STARTED.includes(process.state);
        lastState = process.state;
        try {
          runner.control(verb, taskPath);
        } catch (error) {
          end(unreachable(formatError(error)));
          return;
        }
        // dekit sends no event for a process already in the state
        if (verb === "start" && wasStarted) end();
        else if (verb === "stop" && DOWN.includes(process.state)) end();
        else if (verb !== "stop") reportHolders(process, processes);
        return;
      }
      if (!process) return;

      const started = STARTED.includes(process.state);
      if (!started) wentDown = true;
      // A job that ended goes from `done` to `starting` with no down state between
      const newRun = process.state === "starting" && lastState !== "starting";
      lastState = process.state;

      if (verb === "stop") {
        if (DOWN.includes(process.state)) end();
        else if (wentDown && started) {
          const needers = processes.filter((each) => each.live && each.deps?.includes(taskPath));
          const because =
            needers.length > 0
              ? `, because ${quoted(needers.map((each) => each.name))} needs it`
              : "";
          end(new Error(`'${name}' started again${because}.`));
        }
        return;
      }

      if (started && (verb === "start" || wentDown || !wasStarted || newRun)) end();
      else reportHolders(process, processes);
    };

    /** Name the dependencies that hold back a process dekit wants to start, once */
    const reportHolders = (process: RunnerProcess, processes: RunnerProcess[]) => {
      if (waitsFor || process.state !== "idle" || !process.live) return;
      const holding = (process.deps ?? []).flatMap((dep) => {
        const found = processes.find((each) => each.taskPath === dep);
        return found && found.state !== "ready" && found.state !== "done" ? [found.name] : [];
      });
      if (holding.length === 0) return;
      waitsFor = holding;
      onWaiting(holding);
    };

    close = runner.watch({ onChange, onError: (message) => end(unreachable(message)) });
    // A watch that ended at once, from its first event, closes itself here
    if (ended) close();
  });
}

const quoted = (names: string[]) => names.map((name) => `'${name}'`).join(", ");
