// No Node.js import: `@den-ai/muxa/parser` exports `dependencyError`, and a browser loads that export

import { listText } from "./list-text.js";

/** A process as `--dep` names it: its name as typed, or its command, and the names it waits for */
export interface Waiting {
  typed: string;
  deps: string[];
}

/**
 * The processes each one waits for by `--dep`. Throws on a name that no process has, and on one
 * that more than one has, which `labelOf` tells apart.
 */
export function depEdges<T extends Waiting>(processes: T[], labelOf: (process: T) => string) {
  const tabNames = processes.map(({ typed }) => typed);
  return new Map(
    processes.map((entry): [T, T[]] => [
      entry,
      entry.deps.map((name) => {
        const [dependency, ...others] = processes.filter(({ typed }) => typed === name);
        if (!dependency) {
          throw new Error(`No process '${name}' to depend on. Processes: ${listText(tabNames)}`);
        }
        if (others.length > 0) {
          const labels = [dependency, ...others].map(labelOf);
          throw new Error(`More than one process '${name}' to depend on: ${listText(labels)}`);
        }
        return dependency;
      }),
    ]),
  );
}

/** Throws on processes that wait on each other; `edges` has each process, also one that waits on none */
export function rejectLoop<T extends Pick<Waiting, "typed">>(edges: Map<T, T[]>): void {
  const loop = findLoop(edges);
  if (!loop) return;
  const loopNames = loop.map(({ typed }) => typed);
  throw new Error(
    loopNames.length === 1
      ? `${loopNames[0]} waits on itself`
      : `${listText(loopNames)} wait on each other`,
  );
}

/** The processes of the first loop, in the order they wait on each other */
function findLoop<T>(edges: Map<T, T[]>): T[] | undefined {
  const done = new Set<T>();
  const visit = (node: T, stack: T[]): T[] | undefined => {
    const start = stack.indexOf(node);
    if (start >= 0) return stack.slice(start);
    if (done.has(node)) return undefined;
    for (const next of edges.get(node) as T[]) {
      const loop = visit(next, [...stack, node]);
      if (loop) return loop;
    }
    done.add(node);
    return undefined;
  };
  for (const node of edges.keys()) {
    const loop = visit(node, []);
    if (loop) return loop;
  }
  return undefined;
}

/**
 * The error muxa stops with, before anything starts, for the `--dep` names of these processes: a
 * name no process has, a name two have, or processes that wait on each other. None when they are
 * right. A Compose service's own dependencies need the Compose file, so they are left out.
 */
export function dependencyError(processes: (Waiting & { label: string })[]): string | undefined {
  try {
    rejectLoop(depEdges(processes, ({ label }) => label));
    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
}
