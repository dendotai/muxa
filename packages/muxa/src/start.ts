import { recordLogFolder } from "./clean";
import { type FolderLayout, folderLayout } from "./folder-layout";
import { reportEndedProcess } from "./kill-others";
import { startLogFiles } from "./log-files";
import { offerLogsLine } from "./logs-line";
import { collectReports, type MuxadConfig, prepareStart } from "./muxad-files";
import { DENO_MISSING_ERROR, detectPackageManager } from "./package-manager";
import type { ParseResult } from "./parser";
import { planProcesses } from "./processes";
import { type AttachResult, type Dekit, type Join, openRunner } from "./runner";
import { joinRunner } from "./second-start";
import { readSettings, resolveLogLimits, resolveProcessListTitle } from "./settings";
import {
  type Ask,
  checkDuplicateNames,
  debugLog,
  formatError,
  listText,
  type Output,
} from "./utils";
import { discoverWorkspaces, uniquePackages } from "./workspace";

/** What a start reads from outside muxa: the folder, the user, and the environment */
export interface StartContext {
  cwd: string;
  ask: Ask;
  output: Output;
  /** Whether a person can answer a question: stdin is a terminal */
  interactive: boolean;
  /** `MUXA_TEST_MODE`: the start writes no log file */
  testMode: boolean;
  /** `FORCE_COLOR` as muxa got it */
  forceColor: string | undefined;
  /** `MUXA_TEST_SKIP_LOGS_LINE_QUESTION` */
  skipLogsLineQuestion: boolean;
  /** Without one, the Runner picks the real dekit, or test mode's */
  dekit?: Dekit;
}

/** Start the processes of `parsed` in the runner of the folder, and return muxa's exit code */
export async function runStart(parsed: ParseResult, context: StartContext): Promise<number> {
  const { cwd, ask, output } = context;

  const workspace = discoverWorkspaces(cwd);
  debugLog(`Found ${uniquePackages(workspace).length} workspace packages`);

  const packageManager = detectPackageManager(workspace.root);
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

  const settings = readSettings(cwd);
  const processListTitle = resolveProcessListTitle(cwd, settings);

  const names = processes.map(({ name }) => name).filter((name) => name);
  if (names.length > 0 && !(await checkDuplicateNames(names, ask, output))) return 1;

  const processEnv: { MUXA_RUNNING: "1"; FORCE_COLOR?: "1" } = { MUXA_RUNNING: "1" };
  if (!context.forceColor) processEnv.FORCE_COLOR = "1";

  const runner = openRunner(cwd, processListTitle, processEnv, context.dekit);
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

  let layout: FolderLayout | undefined = folderLayout(cwd);

  // A script or CI job that starts muxa never waits on input
  if (context.interactive && !context.skipLogsLineQuestion) {
    try {
      await offerLogsLine(cwd, ask);
    } catch (error) {
      output.error(
        `Warning: muxa cannot add the muxa logs line to CLAUDE.md: ${formatError(error)}`,
      );
    }
  }

  let logFiles: string[] = [];
  // Test mode starts nothing, so its run gets no start line
  if (!context.testMode) {
    try {
      logFiles = startLogFiles(layout, startedProcesses);
      try {
        recordLogFolder(layout.logDir);
      } catch (error) {
        // Only `muxa clean` misses the folder
        debugLog(
          `muxa cannot add ${layout.shortLogDir} to the log folder list: ${formatError(error)}`,
        );
      }
    } catch (error) {
      output.error(
        `Warning: muxa cannot write log files in ${layout.shortLogDir}: ${formatError(error)}`,
      );
      layout = undefined;
      // dekit's screen hides the warning until the user quits
      if (context.interactive && !(await ask("Continue without log files?", { default: false }))) {
        return 1;
      }
    }
  }

  const muxadConfig: MuxadConfig | undefined = layout
    ? { cwd, logDir: layout.shortLogDir, logFiles, limits: resolveLogLimits(cwd, settings) }
    : undefined;

  let firstCheckError: string | undefined;
  runner.start(
    processes,
    {
      cwd,
      logDir: layout?.logDir,
      env: processEnv,
      mouseScrollSpeed: settings.mouseScrollSpeed,
    },
    join,
    () => {
      // A process that ended before this start does not stop the others
      const endedBefore = (runningProcesses ?? [])
        .filter((process) => process.exit && !started?.has(process.taskPath))
        .map((process) => process.taskPath);
      firstCheckError = prepareStart(runner.root, {
        endedBefore: parsed.killOthers ? endedBefore : undefined,
        config: muxadConfig,
        runnerRuns: runningProcesses !== undefined,
      });
    },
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
  const { ended, watchError, logLimitsError } = collectReports(runner.root, {
    killOthers: parsed.killOthers ?? false,
    hasLogFiles: muxadConfig !== undefined,
    firstCheckError,
  });
  if (logLimitsError) {
    output.error(
      `Warning: muxa cannot keep the log files in ${layout?.shortLogDir} under their size limits: ${logLimitsError}`,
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
