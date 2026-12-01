import type { TransformedCommand } from "./command-builder";
import { type ProcessNames, taskPaths } from "./log-files";
import { listText } from "./utils";

/**
 * The task paths each process waits for: the processes its `--dep` names, by tab name, and the
 * Compose services its Compose service needs. Throws on a name that no
 * process of the command has, and on processes that wait on each other, before anything starts.
 */
export function startOrder(commands: TransformedCommand[], names: ProcessNames[]): string[][] {
  const paths = taskPaths(names);
  // A tab shows the name as typed: dekit.yaml has it as the task's label
  const tabNames = names.map((name) => name.typed);
  const byName = new Map(tabNames.map((name, i) => [name, i]));
  const byService = new Map(
    commands.flatMap((command, i) => (command.compose ? [[command.compose.service, i]] : [])),
  );

  const edges = commands.map((command, i) => {
    if (command.ready && command.compose?.job) {
      throw new Error(
        `${tabNames[i]} takes no --ready: the processes that wait on it start once it ends`,
      );
    }
    const fromDep = (command.deps ?? []).map((name) => {
      const index = byName.get(name);
      if (index === undefined) {
        throw new Error(`No process '${name}' to depend on. Processes: ${listText(tabNames)}`);
      }
      return index;
    });
    const fromCompose = (command.compose?.deps ?? []).flatMap((service) => {
      const index = byService.get(service);
      return index === undefined ? [] : [index];
    });
    return [...new Set([...fromDep, ...fromCompose])];
  });

  const loop = findLoop(edges);
  if (loop) {
    const loopNames = loop.map((i) => tabNames[i] ?? "");
    throw new Error(
      loopNames.length === 1
        ? `${loopNames[0]} waits on itself`
        : `${listText(loopNames)} wait on each other`,
    );
  }
  return edges.map((indexes) => indexes.map((i) => paths[i] ?? ""));
}

/** The processes of the first loop, in the order they wait on each other */
function findLoop(edges: number[][]): number[] | undefined {
  const done = new Set<number>();
  const visit = (node: number, stack: number[]): number[] | undefined => {
    const start = stack.indexOf(node);
    if (start >= 0) return stack.slice(start);
    if (done.has(node)) return undefined;
    for (const next of edges[node] ?? []) {
      const loop = visit(next, [...stack, node]);
      if (loop) return loop;
    }
    done.add(node);
    return undefined;
  };
  for (let node = 0; node < edges.length; node++) {
    const loop = visit(node, []);
    if (loop) return loop;
  }
  return undefined;
}
