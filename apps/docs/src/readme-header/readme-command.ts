// What the README header shows: the README's example command, the processes muxa starts for it,
// and what each process prints in the docs' sample project.
import { explain } from "@/command-explainer/explain";
import { firstProcesses, firstRequestLines, runsApi, startLines } from "@/simulated-screen";
import type { HeaderScript } from "./frames";
import type { HeaderWord } from "./svg";

/** The request lines the first process prints after every process has started */
const LATER_LINES = 4;

/** The muxa command of the README's example: the first line of a code block that starts with `muxa ` */
export function readmeCommand(readme: string): string {
  const command = readme.match(/^muxa .+$/m)?.[0];
  if (!command) throw new Error("the README has no line that starts with `muxa `");
  return command;
}

/** The header's frames' input and the command's coloured words, from muxa's own parser */
export function headerInput(command: string): { script: HeaderScript; words: HeaderWord[] } {
  const explanation = explain(command);
  if (explanation.kind !== "start")
    throw new Error(`the README's command starts no process: ${command}`);
  const processes = explanation.tabNames.map((tabName) => {
    const process = firstProcesses.find((sample) => sample.tabName === tabName);
    if (!process)
      throw new Error(`the docs' sample project has no process with the tab name ${tabName}`);
    return process;
  });
  // A start has a process
  const first = processes[0] as (typeof processes)[number];
  return {
    script: {
      command,
      processes: processes.map((process) => ({
        tabName: process.tabName,
        lines: startLines(process, true),
      })),
      laterLines: runsApi(first) ? firstRequestLines.slice(0, LATER_LINES) : [],
    },
    words: explanation.words,
  };
}
