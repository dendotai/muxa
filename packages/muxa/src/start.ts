import * as os from "node:os";
import type { CommandContext } from "./command-context";
import type { DirLayout } from "./dir-layout";
import { dirLayout } from "./dir-layout";
import { listText } from "./list-text";
import { openStartLogFiles, type StartLogFiles } from "./log-dir";
import { offerLogsLine } from "./logs";
import { type EndedProcess, type MuxadHandle, type MuxadStart, startMuxad } from "./muxad";
import type { StartCommand } from "./parser";
import { duplicateNames, type Process, planProcesses } from "./processes";
import { type AttachResult, openRunner } from "./runner";
import {
  type LogLimits,
  readSettings,
  resolveLogLimits,
  resolveProcessListTitle,
} from "./settings";
import { debugLog, formatError, type Output, shellExitCode } from "./utils";
import { discoverWorkspaces, startWarning, uniquePackages } from "./workspace";

/** What only a start reads */
export interface StartContext extends CommandContext {
  /** `FORCE_COLOR` as muxa got it */
  forceColor: string | undefined;
  /** `MUXA_TEST_SKIP_LOGS_LINE_QUESTION`, or test mode with no terminal on the input */
  skipLogsLineQuestion: boolean;
  /** `realStartFiles`, or `testModeStartFiles`, which writes nothing */
  startFiles: StartFiles;
}

/** What a start writes beside dekit's files */
export interface StartFiles {
  /** The log files of the processes that start, or none after a warning */
  openLogFiles(
    layout: DirLayout,
    started: Process[],
    limits: LogLimits,
    output: Output,
  ): StartLogFiles | undefined;
  /** muxad's files in the runner root, and its first log-limits check */
  startMuxad(root: string, start: MuxadStart): MuxadHandle | undefined;
}

export const realStartFiles: StartFiles = { openLogFiles: openStartLogFiles, startMuxad };

/** Every process muxa starts has `MUXA_RUNNING`, so a script that runs muxa inside one stops here */
export function checkNestedExecution(): void {
  if (process.env.MUXA_RUNNING) {
    throw new Error(
      "Nested muxa execution detected. " +
        "muxa is already running in a parent process. " +
        "This usually happens when a script tries to run muxa.",
    );
  }
}

/** Start the processes of `parsed` in the runner of the directory, and return muxa's exit code */
export async function runStart(parsed: StartCommand, context: StartContext): Promise<number> {
  const { cwd, ask, output } = context;

  const workspace = discoverWorkspaces(cwd);
  debugLog(`Found ${uniquePackages(workspace).length} workspace packages`);

  debugLog(`Detected package manager: ${workspace.scriptManager}`);
  const warning = startWarning(workspace, parsed.commands);
  if (warning) output.error(`Warning: ${warning}`);

  const layout = dirLayout(cwd);
  const settings = readSettings(layout);
  const processListTitle = resolveProcessListTitle(cwd, settings);

  const processEnv: { MUXA_RUNNING: "1"; FORCE_COLOR?: "1" } = { MUXA_RUNNING: "1" };
  if (!context.forceColor) processEnv.FORCE_COLOR = "1";

  const runner = openRunner(layout, processListTitle, context.dekit);
  // A missing Deno, an unknown --dep name, or a loop stops muxa here, before a question or a start
  const plan = runner.plan((running) => planProcesses(parsed, workspace, cwd, running), cwd);
  const { processes } = plan;
  // dekit checks this only at attach, after its up and reload started the processes. A test-mode
  // run reads each answer from its input, and an input that ended answers No.
  if (!context.interactive && !context.testMode) throw new Error("Stdin is not a tty.");

  // Two commands with no name share a name too, which dekit numbers, so only a given name counts
  const duplicates = duplicateNames(processes.map(({ typed }) => typed)).filter((typed) =>
    processes.some(({ name }) => name === typed),
  );
  if (duplicates.length > 0) {
    output.error(
      `Warning: Duplicate tab name${duplicates.length > 1 ? "s" : ""} detected: ${duplicates.join(", ")}`,
    );
    if (!(await ask("Continue with duplicate names?", { default: false }))) return 1;
  }

  for (const { label, current, next } of plan.changed) {
    const question = `${label} already runs "${current}" in this directory. Replace it with "${next}"?`;
    if (!(await ask(question, { default: false }))) return 1;
  }
  // A process that runs on gets no start line in its log file
  const started = new Set(plan.started);
  const startedProcesses = processes.filter(({ taskPath }) => started.has(taskPath));

  if (!context.skipLogsLineQuestion) {
    try {
      await offerLogsLine(layout, ask);
    } catch (error) {
      output.error(
        `Warning: muxa cannot add the muxa logs line to CLAUDE.md: ${formatError(error)}`,
      );
    }
  }

  const limits = resolveLogLimits(layout, settings);
  const startLogFiles = context.startFiles.openLogFiles(layout, startedProcesses, limits, output);
  // dekit's screen hides the warning until the user quits
  if (!startLogFiles) {
    if (!(await ask("Continue without log files?", { default: false }))) return 1;
  }

  // Before muxad's first check, which can rotate the log files the old title's processes write
  runner.stopOtherTitles();
  const muxad = context.startFiles.startMuxad(runner.root, {
    // A process that ended before this start does not stop the others
    endedBefore: parsed.killOthers ? plan.endedBefore : undefined,
    config: startLogFiles?.muxadConfig,
    runnerRuns: plan.joins,
  });
  runner.start(plan, {
    layout,
    logFileOf: startLogFiles?.logFileOf,
    env: processEnv,
    mouseScrollSpeed: settings.mouseScrollSpeed,
  });

  let attached: AttachResult;
  try {
    attached = await runner.attach();
  } catch (error) {
    output.error(`Failed to start dekit: ${formatError(error)}`);
    return 1;
  }
  const { leftRunning, stopError } = attached;
  if (leftRunning.length) {
    const verb = leftRunning.length === 1 ? "keeps" : "keep";
    output.log(`${listText(leftRunning)} ${verb} running. Run muxa here to open them again.`);
  }
  if (stopError) output.error(`Warning: ${stopError}`);
  const { ended, watchError, logLimitsError } = muxad?.reports() ?? {};
  if (logLimitsError) {
    output.error(
      `Warning: muxa cannot keep the log files in ${layout.shortLogDir} under their size limits: ${logLimitsError}`,
    );
  }
  if (watchError) output.error(`Warning: muxa -k cannot watch the processes: ${watchError}`);
  if (ended) {
    const report = reportEndedProcess(ended);
    output.log(report.message);
    return report.code;
  }
  return attached.code;
}

/** What the screen's muxa prints after muxad stopped the runner, and the code muxa exits with */
function reportEndedProcess({ name, exitCode, signal }: EndedProcess): {
  message: string;
  code: number;
} {
  const code = shellExitCode(exitCode, signal);
  if (!signal) {
    return { message: `${name} exited with code ${code}, so muxa stopped every process.`, code };
  }
  const signalName = Object.entries(os.constants.signals).find(([, n]) => n === signal)?.[0];
  return {
    message: `${name} stopped on ${signalName ?? `signal ${signal}`}, so muxa stopped every process.`,
    code,
  };
}
