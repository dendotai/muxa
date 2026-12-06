import * as os from "node:os";
import { dirLayout, recordLogDir } from "./dir-layout";
import { startRun } from "./log-dir";
import { offerLogsLine } from "./logs-line";
import { type EndedProcess, type MuxadHandle, startMuxad } from "./muxad";
import { DENO_MISSING_ERROR } from "./package-manager";
import type { ParseResult } from "./parser";
import { duplicateNames } from "./process-names";
import { planProcesses } from "./processes";
import { type AttachResult, type Dekit, type Join, openRunner } from "./runner";
import { joinRunner } from "./second-start";
import { readSettings, resolveLogLimits, resolveProcessListTitle } from "./settings";
import { type Ask, debugLog, formatError, listText, type Output } from "./utils";
import { discoverWorkspaces, uniquePackages } from "./workspace";

/** What a start reads from outside muxa: the directory, the user, and the environment */
export interface StartContext {
  cwd: string;
  ask: Ask;
  output: Output;
  /** Whether a person can answer a question: stdin is a terminal */
  interactive: boolean;
  /** `MUXA_TEST_MODE`: the start writes no log file and tells muxad nothing */
  testMode: boolean;
  /** `FORCE_COLOR` as muxa got it */
  forceColor: string | undefined;
  /** `MUXA_TEST_SKIP_LOGS_LINE_QUESTION` */
  skipLogsLineQuestion: boolean;
  /** Test mode's dekit or a test's; without one, the real dekit */
  dekit?: Dekit;
}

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
export async function runStart(parsed: ParseResult, context: StartContext): Promise<number> {
  const { cwd, ask, output } = context;

  const workspace = discoverWorkspaces(cwd);
  debugLog(`Found ${uniquePackages(workspace).length} workspace packages`);

  const { packageManager } = workspace;
  debugLog(`Detected package manager: ${packageManager.type}`);
  const runsScripts = parsed.commands.some((cmd) => cmd.type === "script");
  if (packageManager.type === "deno" && !packageManager.available && runsScripts) {
    throw new Error(DENO_MISSING_ERROR);
  }
  if (packageManager.missing && runsScripts) {
    output.error(
      `Warning: ${packageManager.missing} is not in PATH, so muxa runs scripts with npm.`,
    );
  }

  // An unknown --dep name or a loop stops muxa here, before a question or a start
  const processes = planProcesses(parsed, workspace, packageManager, cwd);

  const layout = dirLayout(cwd);
  const settings = readSettings(layout);
  const processListTitle = resolveProcessListTitle(cwd, settings);

  const duplicates = duplicateNames(processes.map(({ name }) => name).filter((name) => name));
  if (duplicates.length > 0) {
    output.error(
      `Warning: Duplicate tab name${duplicates.length > 1 ? "s" : ""} detected: ${duplicates.join(", ")}`,
    );
    if (!(await ask("Continue with duplicate names?", { default: false }))) return 1;
  }

  const processEnv: { MUXA_RUNNING: "1"; FORCE_COLOR?: "1" } = { MUXA_RUNNING: "1" };
  if (!context.forceColor) processEnv.FORCE_COLOR = "1";

  const runner = openRunner(layout, processListTitle, processEnv, context.dekit);
  const runningProcesses = runner.processes();
  let join: Join | undefined;
  if (runningProcesses) {
    // No is the answer with no terminal on the input
    const askJoin: Ask = context.interactive
      ? ask
      : async (question) => {
          output.error(`${question} (y/N) N`);
          return false;
        };
    join = await joinRunner(runner.compare(processes, cwd), askJoin);
    if (!join) return 1;
  }
  // A process that runs on gets no start line in its log file
  const started = join && new Set([...join.start, ...join.restart]);
  const startedProcesses = processes.filter(({ taskPath }) => !started || started.has(taskPath));

  // A script or CI job that starts muxa never waits on input
  if (context.interactive && !context.skipLogsLineQuestion) {
    try {
      await offerLogsLine(layout, ask);
    } catch (error) {
      output.error(
        `Warning: muxa cannot add the muxa logs line to CLAUDE.md: ${formatError(error)}`,
      );
    }
  }

  let logFiles: string[] = [];
  let writesLogFiles = true;
  // Test mode starts nothing, so its run gets no start line
  if (!context.testMode) {
    try {
      logFiles = startRun(layout, startedProcesses);
      try {
        recordLogDir(layout);
      } catch (error) {
        // Only `muxa clean` misses the directory
        debugLog(
          `muxa cannot add ${layout.shortLogDir} to the log directory list: ${formatError(error)}`,
        );
      }
    } catch (error) {
      output.error(
        `Warning: muxa cannot write log files in ${layout.shortLogDir}: ${formatError(error)}`,
      );
      writesLogFiles = false;
      // dekit's screen hides the warning until the user quits
      if (context.interactive && !(await ask("Continue without log files?", { default: false }))) {
        return 1;
      }
    }
  }

  // Before muxad's first check, which can rotate the log files the old title's processes write
  runner.stopOtherTitles();
  let muxad: MuxadHandle | undefined;
  if (!context.testMode) {
    // A process that ended before this start does not stop the others
    const endedBefore = (runningProcesses ?? [])
      .filter((process) => process.exit && !started?.has(process.taskPath))
      .map((process) => process.taskPath);
    muxad = startMuxad(runner.root, {
      endedBefore: parsed.killOthers ? endedBefore : undefined,
      config: writesLogFiles
        ? { logDir: layout.logDir, logFiles, limits: resolveLogLimits(layout, settings) }
        : undefined,
      runnerRuns: runningProcesses !== undefined,
    });
  }
  runner.start(
    processes,
    {
      layout,
      logDir: writesLogFiles ? layout.logDir : undefined,
      env: processEnv,
      mouseScrollSpeed: settings.mouseScrollSpeed,
    },
    join,
  );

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
  return attached.code || 0;
}

/** What the screen's muxa prints after muxad stopped the runner, and the code muxa exits with */
function reportEndedProcess({ name, exitCode, signal }: EndedProcess): {
  message: string;
  code: number;
} {
  if (!signal) {
    return {
      message: `${name} exited with code ${exitCode ?? 0}, so muxa stopped every process.`,
      code: exitCode ?? 0,
    };
  }
  const signalName = Object.entries(os.constants.signals).find(([, n]) => n === signal)?.[0];
  return {
    message: `${name} stopped on ${signalName ?? `signal ${signal}`}, so muxa stopped every process.`,
    // A shell's exit code for a program that a signal stopped
    code: 128 + signal,
  };
}
