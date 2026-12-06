import type { CommandContext } from "./command-context";
import { dirLayout } from "./dir-layout";
import { findProcess } from "./process-names";
import { type ControlVerb, dirRunners } from "./runner";
import { formatError } from "./utils";

const DONE: Record<ControlVerb, string> = {
  restart: "Restarted",
  stop: "Stopped",
  start: "Started",
};

/**
 * Restart, stop, or start the process of this name in the runner of `cwd`, through dekit's command
 * of the same name (ADR 0010), and return muxa's exit code. It takes the names `muxa logs` takes.
 */
export function controlProcess(
  { cwd, output, dekit }: CommandContext,
  verb: ControlVerb,
  name: string,
): number {
  const runners = dirRunners(dirLayout(cwd), dekit).flatMap((runner) => {
    const processes = runner.processes();
    return processes ? [{ runner, processes }] : [];
  });

  const matches = runners.flatMap(({ runner, processes }) => {
    const found = findProcess(processes, name);
    return found ? [{ runner, task: found.taskPath }] : [];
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

  try {
    match.runner.control(verb, match.task);
  } catch (error) {
    throw new Error(`muxa cannot reach the muxa that runs '${name}': ${formatError(error)}`);
  }
  output.log(`${DONE[verb]} ${name}`);
  return 0;
}
