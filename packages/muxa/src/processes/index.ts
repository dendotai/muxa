import * as path from "node:path";
import {
  type ComposeProcess,
  composeCommand,
  composeProcesses,
  readComposeServices,
} from "../compose";
import { imageCommand, imageTabName, volumePrefix } from "../image";
import type { ParsedCommand, ParseResult, ReadyCheck } from "../parser";
import { listText } from "../utils";
import {
  checkScriptsCanRun,
  resolvePackage,
  scriptCommand,
  type WorkspaceConfig,
} from "../workspace";
import { type NamedProcess, nameProcesses } from "./names";

export { controlProcess } from "./control";
export { duplicateNames, findProcess, possibleTaskPaths } from "./names";

/** A process as muxa starts it: one task of dekit.yaml */
export interface Process {
  /** The name given with the process or its default name; empty for a command with neither */
  name: string;
  /** The name as typed, or the command: dekit.yaml has it as the task's label, and the tab shows it */
  typed: string;
  /** `typed` cut to a length a log file name can hold, with a suffix when it would share a log file (ADR 0007) */
  tabName: string;
  /** The command as it runs inside `dir` */
  command: string;
  /** The package directory that `-s` or `-w` names; with none, the process runs in the current directory */
  dir?: string;
  /** The dekit.yaml task path, which names the log file */
  taskPath: string;
  /** The task paths that must be ready, or done for a job, before it starts */
  deps: string[];
  ready?: ReadyCheck;
  /**
   * A Compose service's own check, when no `--ready` is typed: muxa makes it the `ready` only while
   * a process waits on the service (ADR 0013)
   */
  composeCheck?: ReadyCheck;
  /** A Compose service that no `-d` names: a named Compose service needs it */
  added: boolean;
  /** A Compose service that must complete successfully: its dependents wait for it to end */
  job: boolean;
}

/** A process before its names and start order are known */
interface Planned {
  name: string;
  command: string;
  dir?: string;
  deps: string[];
  ready?: ReadyCheck;
  compose?: ComposeProcess;
}

/** A process with its names and files, before its start order is known */
type Named = Planned & Pick<Process, "typed" | "tabName" | "taskPath">;

/**
 * The processes of the parsed command, in the order dekit gets them: the named ones, then the
 * added dependencies. No process takes the log file of a `running` one. Throws on a process that
 * cannot start, a `--dep` that names no process or more than one, and a loop, before anything
 * starts.
 */
export function planProcesses(
  parsed: ParseResult,
  workspace: WorkspaceConfig,
  cwd = process.cwd(),
  running: NamedProcess[] = [],
): Process[] {
  // Before any other check, and before docker runs for a Compose service
  if (parsed.commands.some((cmd) => cmd.type === "script")) checkScriptsCanRun(workspace);

  // `-s .` runs a root script, which needs no workspace config
  const needsWorkspace = parsed.commands.some(
    (cmd) => cmd.type === "workspace" || (cmd.type === "script" && cmd.target !== "."),
  );
  if (needsWorkspace && workspace.type === null) {
    throw new Error(
      "No workspace configuration found\n" +
        "Please ensure you're in a monorepo root with workspaces configured",
    );
  }

  const services = parsed.commands.flatMap((cmd) => (cmd.type === "compose" ? [cmd.service] : []));
  const compose = services.length > 0 ? composeProcesses(services, readComposeServices(cwd)) : [];
  const namedServices = new Map(
    compose.filter(({ added }) => !added).map((composed) => [composed.service, composed]),
  );
  const fromCompose = (composed: ComposeProcess, name?: string): Planned => ({
    name: name ?? composed.service,
    command: composeCommand(composed.service),
    deps: [],
    compose: composed,
  });

  const planned: Planned[] = [
    ...parsed.commands.map(
      (cmd): Planned => ({
        ...(cmd.type === "compose"
          ? // composeProcesses returns each named service, or throws
            fromCompose(namedServices.get(cmd.service) as ComposeProcess, cmd.name)
          : planCommand(cmd, workspace, cwd)),
        deps: cmd.deps ?? [],
        ...(cmd.ready && { ready: cmd.ready }),
      }),
    ),
    ...compose.filter(({ added }) => added).map((composed) => fromCompose(composed)),
  ];

  const withNames: Named[] = nameProcesses(
    planned.map((entry) => ({ ...entry, typed: entry.name || entry.command })),
    running,
  );
  const waitsOn = startOrder(withNames, cwd);
  const waitedOn = new Set([...waitsOn.values()].flat());

  return withNames.map((named): Process => {
    const { compose: composed, ...rest } = named;
    // A Compose service's own check counts only when a process waits on it (ADR 0013)
    const ready = rest.ready ?? (waitedOn.has(named) ? composed?.ready : undefined);
    return {
      ...rest,
      deps: (waitsOn.get(named) ?? []).map(({ taskPath }) => taskPath),
      ...(ready && { ready }),
      ...(!rest.ready && composed?.ready && { composeCheck: composed.ready }),
      added: composed?.added ?? false,
      job: composed?.job ?? false,
    };
  });
}

function planCommand(
  cmd: Exclude<ParsedCommand, { type: "compose" }>,
  workspace: WorkspaceConfig,
  cwd: string,
): Omit<Planned, "deps"> {
  switch (cmd.type) {
    case "image": {
      const name = cmd.name || imageTabName(cmd.image);
      return withCommand(
        imageCommand(cmd.image, cmd.env, volumePrefix(cwd, name, cmd.image)),
        name,
      );
    }
    case "command":
      return withCommand(cmd.command, cmd.name || "");
    case "script": {
      const { command, dir, info } = scriptCommand(workspace, cmd.target, cmd.script);
      // The root package's default name is a literal "." (ADR 0005)
      const packageName = cmd.target === "." ? "." : info.dirName;
      return {
        ...withCommand(command, cmd.name || ""),
        name: cmd.name || `${packageName}:${cmd.script}`,
        dir,
      };
    }
    case "workspace": {
      const info = resolvePackage(cmd.target, workspace);
      return {
        ...withCommand(cmd.command, cmd.name || info.dirName),
        dir: path.join(workspace.root, info.path),
      };
    }
  }
}

function withCommand(command: string, name: string): Omit<Planned, "deps"> {
  return { name, command };
}

/**
 * The processes each one waits for: the processes its `--dep` names, by the name its tab shows, and
 * the Compose services its Compose service needs. Throws on a name that no process of the command
 * has or that more than one has, and on processes that wait on each other.
 */
function startOrder(processes: Named[], cwd: string): Map<Named, Named[]> {
  const tabNames = processes.map(({ typed }) => typed);
  const byService = new Map(
    processes.flatMap((entry) => (entry.compose ? [[entry.compose.service, entry]] : [])),
  );

  const edges = new Map(
    processes.map((entry) => {
      if (entry.ready && entry.compose?.job) {
        throw new Error(
          `${entry.typed} takes no --ready: the processes that wait on it start once it ends`,
        );
      }
      const fromDep = entry.deps.map((name) => {
        const [dependency, ...others] = processes.filter(({ typed }) => typed === name);
        if (!dependency) {
          throw new Error(`No process '${name}' to depend on. Processes: ${listText(tabNames)}`);
        }
        if (others.length > 0) {
          const commands = [dependency, ...others].map(({ command, dir }) =>
            dir ? `${command} in ${path.relative(cwd, dir) || "."}` : command,
          );
          throw new Error(`More than one process '${name}' to depend on: ${listText(commands)}`);
        }
        return dependency;
      });
      const fromServices = (entry.compose?.deps ?? []).flatMap((service) => {
        const dependency = byService.get(service);
        return dependency ? [dependency] : [];
      });
      return [entry, [...new Set([...fromDep, ...fromServices])]];
    }),
  );

  const loop = findLoop(edges);
  if (loop) {
    const loopNames = loop.map(({ typed }) => typed);
    throw new Error(
      loopNames.length === 1
        ? `${loopNames[0]} waits on itself`
        : `${listText(loopNames)} wait on each other`,
    );
  }
  return edges;
}

/** The processes of the first loop, in the order they wait on each other */
function findLoop(edges: Map<Named, Named[]>): Named[] | undefined {
  const done = new Set<Named>();
  const visit = (node: Named, stack: Named[]): Named[] | undefined => {
    const start = stack.indexOf(node);
    if (start >= 0) return stack.slice(start);
    if (done.has(node)) return undefined;
    for (const next of edges.get(node) ?? []) {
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
