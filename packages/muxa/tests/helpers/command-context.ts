import type { CommandContext } from "@/command-context";
import { type ScriptedDekit, scriptedDekit } from "./scripted-dekit";

/** A command context for a unit test, and every line it prints and question it asks, in order */
export interface RecordedContext extends CommandContext {
  dekit: ScriptedDekit;
  /** `log: <line>`, `error: <line>`, and `ask: <question>` with ` (Y/n)` or ` (y/N)` for its default */
  lines: string[];
}

export function recordedContext(
  cwd: string,
  {
    answers = [],
    dekit = scriptedDekit(),
    interactive = true,
    testMode = true,
  }: {
    /** The answer to each question, in order; a question with none left fails the test */
    answers?: boolean[];
    dekit?: ScriptedDekit;
    interactive?: boolean;
    testMode?: boolean;
  } = {},
): RecordedContext {
  const lines: string[] = [];
  const left = [...answers];
  return {
    cwd,
    lines,
    dekit,
    interactive,
    testMode,
    ask: async (question, { default: yes }) => {
      lines.push(`ask: ${question} ${yes ? "(Y/n)" : "(y/N)"}`);
      const answer = left.shift();
      if (answer === undefined) throw new Error(`No answer for: ${question}`);
      return answer;
    },
    output: {
      log: (message) => lines.push(`log: ${message}`),
      error: (message) => lines.push(`error: ${message}`),
    },
  };
}
