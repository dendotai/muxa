import type { Dekit, DekitExit, DekitResult } from "@/runner";

/** A dekit for unit tests: it records each command it gets and answers from the test's script */
export interface ScriptedDekit extends Dekit {
  /** Each command without its `-C <root>`, as `ls --json`; the console shows as `console` */
  calls: string[];
  /** The text of each dekit.yaml written, by its path */
  written: Map<string, string>;
}

interface Script {
  /** The output of a command that reads; undefined fails it */
  read?: (command: string) => string | undefined;
  /** How a command that changes something fails: its stderr, with status 1, or its result; undefined succeeds */
  fail?: (command: string) => string | DekitResult | undefined;
  /** What the console does before it exits, such as a signal to muxa */
  onAttach?: () => void;
  /** How the console ends; by default with code 0 */
  exit?: DekitExit;
}

const ok = (stdout: string): DekitResult => ({ status: 0, stdout, stderr: "" });
const failed = (stderr: string): DekitResult => ({ status: 1, stdout: "", stderr });

export function scriptedDekit({ read, fail, onAttach, exit }: Script = {}): ScriptedDekit {
  const calls: string[] = [];
  const written = new Map<string, string>();
  const commandOf = (args: string[]) => args.slice(2).join(" ") || "console";
  const record = (args: string[]) => {
    const command = commandOf(args);
    calls.push(command);
    return command;
  };
  return {
    calls,
    written,
    read(args) {
      const command = record(args);
      const output = read?.(command);
      return output === undefined ? failed("") : ok(output);
    },
    run(args) {
      const command = record(args);
      const error = fail?.(command);
      if (error === undefined) return ok("");
      return typeof error === "string" ? failed(error) : error;
    },
    spawn(args) {
      record(args);
    },
    async attach(args) {
      record(args);
      onAttach?.();
      return exit ?? { code: 0, signal: null };
    },
    writeConfig(file, yaml) {
      written.set(file, yaml);
    },
  };
}

/** `dekit ls --json` with these tasks */
export const lsJson = (...tasks: object[]) => JSON.stringify({ tasks });

/** `dekit runner status --json` of a runner that runs, or of one that does not */
export const statusJson = (running: boolean) =>
  JSON.stringify({ status: running ? "running" : "stopped" });
