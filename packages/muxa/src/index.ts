#!/usr/bin/env node
import { confirm } from "@den-ai/yeah-no";
import { version as VERSION } from "../package.json";
import { recordLogFolder, runClean } from "./clean";
import { type FolderLayout, folderLayout } from "./folder-layout";
import {
  readEndedProcess,
  readWatchError,
  removeKillOthers,
  removeKillOthersReports,
  reportEndedProcess,
  writeKillOthers,
} from "./kill-others";
import { startLogFiles } from "./log-files";
import { printLog } from "./logs";
import { offerLogsLine } from "./logs-line";
import { runMigrate } from "./migrate";
import {
  enforceLogLimits,
  type MuxadConfig,
  readLogLimitsError,
  removeLogLimitsError,
  runMuxad,
  writeMuxadConfig,
} from "./muxad";
import { DENO_MISSING_ERROR, detectPackageManager } from "./package-manager";
import { parseArguments, RESERVED_WORDS } from "./parser";
import { controlProcess } from "./process-control";
import { planProcesses } from "./processes";
import { type AttachResult, type Join, MUXAD_ENV, openRunner } from "./runner";
import { joinRunner } from "./second-start";
import { readSettings, resolveLogLimits, resolveProcessListTitle } from "./settings";
import {
  checkDuplicateNames,
  checkNestedExecution,
  debugLog,
  formatError,
  listText,
} from "./utils";
import { discoverWorkspaces, formatWorkspaceList, uniquePackages } from "./workspace";

// Main execution
async function main() {
  try {
    if (process.env[MUXAD_ENV] === "1") {
      // dekit starts muxad in the runner root
      runMuxad(process.cwd());
      return;
    }

    // Parse arguments
    const args = process.argv.slice(2);
    if (args.length === 0) {
      showHelp();
      process.exit(0);
    }

    const parsed = parseArguments(args);

    // Handle special commands
    if (parsed.help) {
      showHelp();
      process.exit(0);
    }

    if (parsed.version) {
      console.log(VERSION);
      process.exit(0);
    }

    if (parsed.workspaces) {
      const workspace = discoverWorkspaces();
      console.log(formatWorkspaceList(workspace));
      process.exit(0);
    }

    if (parsed.verbCall?.verb === "logs") {
      await printLog(process.cwd(), parsed.verbCall.process, parsed.verbCall.follow);
      return;
    }

    if (parsed.clean) {
      await runClean(parsed.yes ?? false);
      return;
    }

    if (parsed.verbCall) {
      const { verb, process: name } = parsed.verbCall;
      controlProcess(process.cwd(), verb, name);
      return;
    }

    if (parsed.migrate) {
      await runMigrate(process.cwd(), { dryRun: parsed.dryRun ?? false, yes: parsed.yes ?? false });
      return;
    }

    // We need commands to proceed
    if (parsed.commands.length === 0) {
      showHelp();
      process.exit(0);
    }

    // After the commands that start nothing: an agent that muxa runs as a process reads the other processes with `muxa logs`
    checkNestedExecution();

    // Discover workspace configuration
    const workspace = discoverWorkspaces();
    debugLog(`Found ${uniquePackages(workspace).length} workspace packages`);

    // Detect package manager
    const packageManager = detectPackageManager(workspace.root);
    debugLog(`Detected package manager: ${packageManager.type}`);
    const runsScripts = parsed.commands.some((cmd) => cmd.type === "script");
    if (packageManager.type === "deno" && !packageManager.available && runsScripts) {
      throw new Error(DENO_MISSING_ERROR);
    }
    if (packageManager.missing && runsScripts) {
      console.error(
        `Warning: ${packageManager.missing} is not in PATH, so muxa runs scripts with npm.`,
      );
    }

    const cwd = process.cwd();
    // An unknown --dep name or a loop stops muxa here, before a question or a start
    const processes = planProcesses(parsed, workspace, packageManager, cwd);

    const settings = readSettings(cwd);
    const processListTitle = resolveProcessListTitle(cwd, settings);

    const names = processes.map(({ name }) => name).filter((name) => name);
    if (names.length > 0) {
      const shouldContinue = await checkDuplicateNames(names);
      if (!shouldContinue) {
        process.exit(1);
      }
    }

    const processEnv: Record<string, string> = { MUXA_RUNNING: "1" };
    if (!process.env.FORCE_COLOR) processEnv.FORCE_COLOR = "1";

    const runner = openRunner(cwd, processListTitle, processEnv);
    const runningProcesses = runner.processes();
    let join: Join | undefined;
    if (runningProcesses) {
      join = await joinRunner(runner.compare(processes, cwd));
      if (!join) process.exit(1);
    }
    // A process that runs on gets no start line in its log file
    const started = join && new Set([...join.start, ...join.restart]);
    const startedProcesses = processes.filter(({ taskPath }) => !started || started.has(taskPath));

    let layout: FolderLayout | undefined = folderLayout(cwd);

    try {
      await offerLogsLine(cwd);
    } catch (error) {
      console.error(
        `Warning: muxa cannot add the muxa logs line to CLAUDE.md: ${formatError(error)}`,
      );
    }

    const testMode = process.env.MUXA_TEST_MODE === "true";

    let logFiles: string[] = [];
    // Test mode starts nothing, so its run gets no start line
    if (!testMode) {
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
        console.error(
          `Warning: muxa cannot write log files in ${layout.shortLogDir}: ${formatError(error)}`,
        );
        layout = undefined;
        // dekit's screen hides the warning until the user quits
        if (
          process.stdin.isTTY &&
          !(await confirm("Continue without log files?", { default: false }))
        ) {
          process.exit(1);
        }
      }
    }

    const muxadConfig: MuxadConfig | undefined = layout
      ? { cwd, logDir: layout.shortLogDir, logFiles, limits: resolveLogLimits(cwd, settings) }
      : undefined;

    let logLimitsError: string | undefined;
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
        const { root } = runner;
        // A process that ended before this start does not stop the others
        const endedBefore = (runningProcesses ?? [])
          .filter((process) => process.exit && !started?.has(process.taskPath))
          .map((process) => process.taskPath);
        if (parsed.killOthers) writeKillOthers(root, endedBefore);
        else removeKillOthers(root);
        removeKillOthersReports(root);

        if (muxadConfig) {
          writeMuxadConfig(root, muxadConfig, runningProcesses !== undefined);
          removeLogLimitsError(root);
          try {
            // Before dekit writes, when a rotation loses no line; muxad checks from then on
            enforceLogLimits(muxadConfig);
          } catch (error) {
            logLimitsError = formatError(error);
          }
        }
      },
    );

    let attached: AttachResult;
    try {
      attached = await runner.attach();
    } catch (error) {
      console.error("Failed to start dekit:", formatError(error));
      process.exit(1);
    }
    const { leftRunning, stopError } = attached;
    if (leftRunning.length) {
      const verb = leftRunning.length === 1 ? "keeps" : "keep";
      console.log(`${listText(leftRunning)} ${verb} running. Run muxa here to open them again.`);
    }
    if (stopError) console.error(`Warning: ${stopError}`);
    // After the stop, so muxad writes no later check; dekit's screen would hide the warning during the run
    const error = readLogLimitsError(runner.root) ?? logLimitsError;
    if (error) {
      console.error(
        `Warning: muxa cannot keep the log files in ${layout?.shortLogDir} under their size limits: ${error}`,
      );
    }
    const watchError = parsed.killOthers && readWatchError(runner.root);
    if (watchError) console.error(`Warning: muxa -k cannot watch the processes: ${watchError}`);
    const ended = readEndedProcess(runner.root);
    if (ended) {
      const report = reportEndedProcess(ended);
      console.log(report.message);
      process.exit(report.code);
    }
    process.exit(attached.code || 0);
  } catch (error) {
    console.error(`Error: ${formatError(error)}`);
    process.exit(1);
  }
}

function showHelp() {
  console.log(`muxa ${VERSION} - Run multiple processes with monorepo awareness

Usage:
  muxa [commands...]                    Run commands in parallel
  muxa -c <command> [name] ...          Run arbitrary commands
  muxa -s <package> <script> [name] ... Run package.json scripts
  muxa -w <package> <command> [name] ...Run commands in workspace context
  muxa -d <service> [name] ...          Run Docker Compose services
  muxa -i [KEY=value ...] <image> [name] ...
                                        Run Docker images
  muxa workspaces                       List all workspace packages
  muxa migrate [--dry-run] [--yes]      Try muxa in place of each parallel script, then replace it
  muxa check                            List the scripts muxa migrate replaces
  muxa logs <process> [-f]              Print a process's output since the last start
  muxa restart|stop|start <process>     Restart, stop, or start a process of the running muxa
  muxa clean [-y]                       Delete the log files of every folder where muxa ran

Examples:
  # Simple commands (like concurrently)
  muxa 'npm run dev' 'npm test'
  
  # Advanced commands
  muxa -c 'npm run dev' api -c 'npm test' test
  
  # Workspace scripts
  muxa -s backend dev -s frontend start
  
  # Mixed usage
  muxa -s backend dev api -w mobile 'npx expo start' expo

  # Compose services beside a workspace script
  muxa -d postgres -d redis -s backend dev

  # A Docker image with no Compose file
  muxa -i POSTGRES_PASSWORD=password postgres:16 -s backend dev

  # Stop the server when the tests end
  muxa -k 'npm run server' 'npm run e2e'

  # Start the backend once the database accepts connections
  muxa -d db --ready tcp:5432 -s backend dev api --dep db

Options:
  -c, --command     Run arbitrary command
  -s, --script      Run package.json script in workspace
  -w, --workspace   Run command in workspace directory
  -d, --docker-compose
                    Run a service of the folder's Docker Compose file, and the services it needs
  -i, --image       Run a Docker image, with its ports on 127.0.0.1 and its data kept between runs
  -k, --kill-others When one process exits, stop every process and exit with its code

Options of the process before them:
      --dep <tab name>
                    Start after that process is ready; it starts too. Give it once per process
      --ready <check>
                    When this process is ready: tcp:<port>, http://<url>, log:<text>,
                    cmd:<command>, or file:<path>. With none, once it starts

Other options:
  -f, --follow      With logs: print new output until Ctrl-C
      --dry-run     With migrate: list the scripts and change nothing
  -y, --yes         With clean: delete with no question; with migrate: replace with no question
  -h, --help        Show help
  -V, --version     Show version

Reserved words:
  ${RESERVED_WORDS.join(", ")}
  To run a program with one of these names, use -c: muxa -c logs

Environment:
  MUXA_DEBUG=1      Enable debug output`);
}

// Run main
main();
