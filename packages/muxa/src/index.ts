#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { confirm } from "@den-ai/yeah-no";
import { version as VERSION } from "../package.json";
import { recordLogFolder, runClean } from "./clean";
import { buildCommands, buildProcessNames } from "./command-builder";
import { dekitBinaryPath } from "./dekit";
import {
  readEndedProcess,
  readWatchError,
  removeKillOthers,
  removeKillOthersReports,
  reportEndedProcess,
  writeKillOthers,
} from "./kill-others";
import { resolveLogDir, startLogFiles, taskPaths } from "./log-files";
import { printLog } from "./logs";
import { offerLogsLine } from "./logs-line";
import { runMigrate } from "./migrate";
import {
  enforceLogLimits,
  MUXAD_ENV,
  type MuxadConfig,
  readLogLimitsError,
  removeLogLimitsError,
  runMuxad,
  writeMuxadConfig,
} from "./muxad";
import { runWithNoTerminal } from "./no-terminal";
import { detectPackageManager } from "./package-manager";
import { parseArguments, RESERVED_WORDS } from "./parser";
import { controlProcess } from "./process-control";
import {
  buildDekitConfig,
  mergeTasks,
  otherRoots,
  runnerRoot,
  runnerRuns,
  runnerTasks,
  stopRunner,
  taskName,
  toYaml,
  writeDekitConfig,
} from "./runner";
import { type Join, joinRunner } from "./second-start";
import { readSettings, resolveLogLimits, resolveProcessListTitle } from "./settings";
import { startOrder } from "./start-order";
import {
  checkDuplicateNames,
  checkNestedExecution,
  debugLog,
  formatError,
  listText,
} from "./utils";
import { discoverWorkspaces, formatWorkspaceList } from "./workspace";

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
      controlProcess(dekitBinaryPath(), process.cwd(), verb, name);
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
    debugLog(`Found ${workspace.packages.size} workspace packages`);

    // Detect package manager
    const packageManager = detectPackageManager(workspace.root);
    debugLog(`Detected package manager: ${packageManager.type}`);
    if (packageManager.missing && parsed.commands.some((cmd) => cmd.type === "script")) {
      console.error(
        `Warning: ${packageManager.missing} is not in PATH, so muxa runs scripts with npm.`,
      );
    }

    const cwd = process.cwd();
    const commands = buildCommands(parsed, workspace, packageManager, cwd);

    const settings = readSettings(cwd);
    const processListTitle = resolveProcessListTitle(cwd, settings);

    const processNames = buildProcessNames(commands);
    // An unknown --dep name or a loop stops muxa before a question or a start
    startOrder(commands, processNames);

    // Check for duplicate names
    const names = commands.map((c) => c.name).filter((n) => n);
    if (names.length > 0) {
      const shouldContinue = await checkDuplicateNames(names);
      if (!shouldContinue) {
        process.exit(1);
      }
    }

    const processEnv: Record<string, string> = { MUXA_RUNNING: "1" };
    if (!process.env.FORCE_COLOR) processEnv.FORCE_COLOR = "1";
    const env: NodeJS.ProcessEnv = { ...process.env, ...processEnv };

    const dekit = dekitBinaryPath();
    const root = runnerRoot(cwd, processListTitle);
    const runningTasks = runnerTasks(dekit, root);
    let join: Join | undefined;
    if (runningTasks) {
      join = await joinRunner(
        runningTasks,
        buildDekitConfig(commands, processNames, { cwd, env: processEnv }).tasks,
      );
      if (!join) process.exit(1);
    }
    // A process that runs on gets no start line in its log file
    const paths = taskPaths(processNames);
    const started = join && new Set([...join.start, ...join.restart]);
    const startedNames = processNames.filter((_, i) => !started || started.has(paths[i] ?? ""));

    let logDir: string | undefined = resolveLogDir(cwd);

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
        logFiles = startLogFiles(cwd, logDir, startedNames);
        try {
          recordLogFolder(path.resolve(cwd, logDir));
        } catch (error) {
          // Only `muxa clean` misses the folder
          debugLog(`muxa cannot add ${logDir} to the log folder list: ${formatError(error)}`);
        }
      } catch (error) {
        console.error(`Warning: muxa cannot write log files in ${logDir}: ${formatError(error)}`);
        logDir = undefined;
        // dekit's screen hides the warning until the user quits
        if (
          process.stdin.isTTY &&
          !(await confirm("Continue without log files?", { default: false }))
        ) {
          process.exit(1);
        }
      }
    }

    const muxadConfig: MuxadConfig | undefined = logDir
      ? { cwd, logDir, logFiles, limits: resolveLogLimits(cwd, settings) }
      : undefined;
    const dekitConfig = buildDekitConfig(commands, processNames, {
      cwd,
      logDir: logDir && path.resolve(cwd, logDir),
      env: processEnv,
      mouseScrollSpeed: settings.mouseScrollSpeed,
      // Also with no log files, so a later start with -k finds muxad in the runner
      muxad: { cmd: [process.execPath, path.resolve(process.argv[1] ?? "")], cwd: root },
    });
    if (runningTasks) dekitConfig.tasks = mergeTasks(runningTasks, dekitConfig.tasks);
    const oldRoots = otherRoots(root);
    const reload = ["-C", root, "reload", "--yes"];
    // `up` would start again a process of an earlier start that ended, and a reload adds a new one idle
    const startCommands = join
      ? [
          reload,
          ...join.start.map((task) => ["-C", root, "start", task]),
          ...join.restart.map((task) => ["-C", root, "restart", task]),
        ]
      : [["-C", root, "up"], reload];
    // `.` opens the console of this runner alone; `attach` lists every runner on the machine and
    // stays open while another project runs
    const attachCommand = ["-C", root, "."];
    const quoted = (args: string[]) => `dekit ${args.map((arg) => `'${arg}'`).join(" ")}`;
    for (const args of startCommands) debugLog(`Executing: ${quoted(args)}`);

    if (testMode) {
      console.log(`Would write ${path.join(root, "dekit.yaml")}:`);
      process.stdout.write(toYaml(dekitConfig));
      for (const oldRoot of oldRoots) {
        console.log(`Would execute: ${quoted(stopRunner(oldRoot))}`);
      }
      for (const args of [...startCommands, attachCommand, stopRunner(root)]) {
        console.log(`Would execute: ${quoted(args)}`);
      }

      // Output environment variables that would be set
      for (const [key, value] of Object.entries(env)) {
        if (
          key.startsWith("MUXA_") ||
          key.startsWith("TEST_") ||
          key === "FORCE_COLOR" ||
          key === "CUSTOM_ENV" ||
          key === "SPECIAL_VAR" ||
          key === "NODE_ENV" ||
          key === "PATH" ||
          key === "HOME" ||
          key === "NO_COLOR" ||
          key === "CI" ||
          key === "GITHUB_ACTIONS"
        ) {
          console.log(`${key}=${value}`);
        }
      }

      process.exit(0);
    }

    // The screen hides what dekit prints, so muxa shows it only when a command fails
    const runDekit = (args: string[]) => {
      const result = spawnSync(dekit, args, { env, encoding: "utf8" });
      if (result.error) throw new Error(`muxa cannot start dekit: ${result.error.message}`);
      if (result.status !== 0) {
        throw new Error(`${quoted(args)} failed: ${(result.stderr || result.stdout).trim()}`);
      }
    };

    for (const oldRoot of oldRoots) {
      if (runnerRuns(dekit, oldRoot)) runDekit(stopRunner(oldRoot));
    }
    writeDekitConfig(cwd, root, dekitConfig);
    // A process that ended before this start does not stop the others
    const endedBefore = (runningTasks ?? [])
      .filter((task) => task.state === "exited" && !started?.has(task.path))
      .map((task) => task.path);
    if (parsed.killOthers) writeKillOthers(root, endedBefore);
    else removeKillOthers(root);
    removeKillOthersReports(root);

    let logLimitsError: string | undefined;
    if (muxadConfig) {
      writeMuxadConfig(root, muxadConfig, runningTasks !== undefined);
      removeLogLimitsError(root);
      try {
        // Before dekit writes, when a rotation loses no line; muxad checks from then on
        enforceLogLimits(muxadConfig);
      } catch (error) {
        logLimitsError = formatError(error);
      }
    }

    for (const args of startCommands) runDekit(args);

    /** After the runner stops: the warnings dekit's screen would hide, and -k's report */
    const exitAfterRun = (code: number) => {
      // After the stop, so muxad writes no later check
      const error = readLogLimitsError(root) ?? logLimitsError;
      if (error) {
        console.error(
          `Warning: muxa cannot keep the log files in ${logDir} under their size limits: ${error}`,
        );
      }
      const watchError = parsed.killOthers && readWatchError(root);
      if (watchError) console.error(`Warning: muxa -k cannot watch the processes: ${watchError}`);
      const ended = readEndedProcess(root);
      if (ended) {
        const report = reportEndedProcess(ended);
        console.log(report.message);
        process.exit(report.code);
      }
      process.exit(code);
    };

    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      const startedPaths = paths.filter((taskPath) => !started || started.has(taskPath));
      const code = await runWithNoTerminal({
        dekit,
        root,
        outputs: logFiles.map((file, i) => ({
          file,
          tabName: dekitConfig.tasks[startedPaths[i] ?? ""]?.label ?? "",
        })),
        endedBefore,
        killOthers: parsed.killOthers ?? false,
        stop: () => {
          if (runnerRuns(dekit, root)) runDekit(stopRunner(root));
        },
      });
      exitAfterRun(code ?? 0);
    }

    const attach = spawn(dekit, attachCommand, { stdio: "inherit", env });

    attach.on("error", (err) => {
      console.error("Failed to start dekit:", err.message);
      process.exit(1);
    });

    let stopOnExit = false;
    attach.on("exit", (code) => {
      try {
        // A deleted root fails every dekit command
        fs.mkdirSync(root, { recursive: true });
        // A runner that a quit choice stops takes no new client, so `dekit ls` waits for it to go and
        // fails; after Detach it answers
        const leftRunning = (stopOnExit ? undefined : runnerTasks(dekit, root))?.filter(
          (task) => !["idle", "done", "exited"].includes(task.state),
        );
        if (leftRunning?.length) {
          const names = leftRunning.map(taskName);
          const verb = names.length === 1 ? "keeps" : "keep";
          console.log(`${listText(names)} ${verb} running. Run muxa here to open them again.`);
        } else if (runnerRuns(dekit, root)) {
          runDekit(stopRunner(root));
        }
      } catch (error) {
        // A quit choice can finish stopping the runner between the check and the stop
        if (runnerRuns(dekit, root)) console.error(`Warning: ${formatError(error)}`);
      }
      exitAfterRun(code || 0);
    });

    // A closed terminal sends SIGHUP; without a handler muxa dies before it stops the runner
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
      process.on(signal, () => {
        stopOnExit = true;
        attach.kill("SIGTERM");
      });
    }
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
