import * as fs from "node:fs";
import { parse as parseYaml } from "yaml";
import { parseArguments } from "@/parser";
import type { DekitConfig } from "@/runner";
import { runStart } from "@/start";
import { formatError } from "@/utils";
import { type MuxaProcess, processesOfConfig } from "./muxa-runner";
import { scriptedDekit } from "./scripted-dekit";

export interface StartConfigResult {
  /** The dekit.yaml the start wrote, or null when it stopped before */
  config: DekitConfig | null;
  /** The error the start stopped on, as muxa prints it after `Error: ` */
  error: string | null;
}

/**
 * The dekit.yaml of a start in `cwd` (the current directory by default), from a scripted dekit.
 * The start runs in test mode, so it writes no file and asks nothing. `env` holds variables that
 * muxa reads while the start runs, such as `PATH`.
 */
export async function startConfig(
  args: string[],
  options: { cwd?: string; env?: Record<string, string>; forceColor?: string } = {},
): Promise<StartConfigResult> {
  // The Runner skips muxad's step for a dekit that starts no process
  const dekit = { ...scriptedDekit({ read: () => undefined }), startsProcesses: false };
  const saved = Object.fromEntries(
    Object.keys(options.env ?? {}).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, options.env);
  try {
    await runStart(parseArguments(args), {
      // As muxa's process.cwd() gives it
      cwd: fs.realpathSync(options.cwd ?? process.cwd()),
      ask: async () => false,
      output: { log: () => {}, error: () => {} },
      interactive: false,
      testMode: true,
      forceColor: options.forceColor,
      skipLogsLineQuestion: true,
      dekit,
    });
  } catch (error) {
    return { config: null, error: formatError(error) };
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  const [yaml] = dekit.written.values();
  return { config: yaml === undefined ? null : (parseYaml(yaml) as DekitConfig), error: null };
}

/** The processes of a start's dekit.yaml, in the order muxa starts them */
export async function startProcesses(
  args: string[],
  cwd?: string,
  env?: Record<string, string>,
): Promise<{ processes: MuxaProcess[] | null; error: string | null }> {
  const { config, error } = await startConfig(args, { cwd, env });
  return { processes: config && processesOfConfig(config), error };
}

/** The `cmd` of the first task: an argument list when muxa runs it in a shell */
export async function startCommand(
  args: string[],
  cwd?: string,
): Promise<{ command: string | string[] | null; error: string | null }> {
  const { config, error } = await startConfig(args, { cwd });
  return { command: (config && Object.values(config.tasks)[0]?.cmd) ?? null, error };
}
