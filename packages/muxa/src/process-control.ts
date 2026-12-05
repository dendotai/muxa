import { findProcess } from "./logs";
import { type ControlVerb, type Dekit, folderRunners } from "./runner";
import { formatError } from "./utils";

const DONE: Record<ControlVerb, string> = {
  restart: "Restarted",
  stop: "Stopped",
  start: "Started",
};

/**
 * Restart, stop, or start the process of this name in the runner of `cwd`, through dekit's command
 * of the same name (ADR 0010). It takes the names `muxa logs` takes.
 */
export function controlProcess(cwd: string, verb: ControlVerb, name: string, dekit?: Dekit): void {
  const runners = folderRunners(cwd, dekit).flatMap((runner) => {
    const processes = runner.processes();
    return processes ? [{ runner, processes }] : [];
  });

  const matches = runners.flatMap(({ runner, processes }) => {
    const logged = processes.map((process) => ({
      name: process.name,
      file: `${process.taskPath}.log`,
    }));
    const file = findProcess(logged, name);
    return file ? [{ runner, task: file.replace(/\.log$/, "") }] : [];
  });

  const [match] = matches;
  if (!match) {
    const names = [
      ...new Set(runners.flatMap(({ processes }) => processes.map((process) => process.name))),
    ];
    throw new Error(
      `No muxa in this folder runs '${name}'. Start it with muxa first.` +
        (names.length > 0 ? `\nRunning processes: ${names.join(", ")}` : ""),
    );
  }
  if (matches.length > 1) {
    throw new Error(
      `'${name}' runs in ${matches.length} muxa sessions in this folder. Quit all but one, then run the command again.`,
    );
  }

  try {
    match.runner.control(verb, match.task);
  } catch (error) {
    throw new Error(`muxa cannot reach the muxa that runs '${name}': ${formatError(error)}`);
  }
  console.log(`${DONE[verb]} ${name}`);
}
