import * as path from "node:path";
import type { CommandContext } from "./command-context";
import { listText } from "./list-text";
import { readyCheckText, type StartCommand } from "./parser";
import type { Process } from "./processes";
import { planStart } from "./start";

const LABEL_WIDTH = 12;

/** Print what a start would do, with no question and no write, and return muxa's exit code */
export function runDryRun(parsed: StartCommand, context: CommandContext): number {
  const { cwd, output } = context;
  const { plan, duplicates } = planStart(parsed, context);
  if (duplicates) output.error(duplicates);

  const { processes, started } = plan;
  const replaced = new Map(plan.changed.map(({ taskPath, current }) => [taskPath, current]));
  const alreadyRunning = processes.filter((process) => !started.includes(process));

  const count = `${started.length} ${started.length === 1 ? "process" : "processes"}`;
  const blocks = [
    started.length > 0 ? `muxa would start ${count}:` : "muxa would start nothing.",
    ...started.map((process) => describe(process, processes, cwd, replaced.get(process.taskPath))),
    ...(alreadyRunning.length > 0
      ? [`Already running: ${listText(alreadyRunning.map(({ typed }) => typed))}`]
      : []),
  ];
  output.log(blocks.join("\n\n"));
  return 0;
}

function describe(
  process: Process,
  processes: Process[],
  cwd: string,
  replaces: string | undefined,
): string {
  const names = (found: Process[]) => listText(found.map(({ typed }) => typed));
  const waitsFor = processes.filter(({ taskPath }) => process.deps.includes(taskPath));
  const neededBy = process.added
    ? processes.filter(({ deps }) => deps.includes(process.taskPath))
    : [];
  const rows: [string, string | undefined][] = [
    whatRuns(process),
    ["replaces", replaces],
    ["directory", path.relative(cwd, process.dir ?? cwd) || "."],
    // A Compose service's own check is not one that the user typed
    [
      "ready when",
      process.ready && !process.ownReadyCheck ? readyCheckText(process.ready) : undefined,
    ],
    ["waits for", names(waitsFor)],
    ["needed by", names(neededBy)],
  ];
  return [
    process.typed,
    ...rows.flatMap(([label, value]) =>
      value ? [`  ${`${label}:`.padEnd(LABEL_WIDTH)}${value}`] : [],
    ),
  ].join("\n");
}

/** A container shows as its image or service: the command that muxa makes for it is a shell script */
function whatRuns({ container, command }: Process): [string, string] {
  if (!container) return ["command", command];
  if ("image" in container) return ["image", container.image];
  return ["service", `${container.service} (Docker Compose)`];
}
