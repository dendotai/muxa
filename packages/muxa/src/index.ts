#!/usr/bin/env node
import { confirm } from "@den-ai/yeah-no";
import { version as VERSION } from "../package.json";
import { runClean } from "./clean";
import type { CommandContext } from "./command-context";
import { printLog } from "./logs";
import { runMigrate } from "./migrate";
import { runMuxad } from "./muxad";
import { parseArguments, RESERVED_WORDS } from "./parser";
import { controlProcess } from "./process-control";
import { MUXAD_ENV, realDekit, runnerAt } from "./runner";
import { checkNestedExecution, runStart } from "./start";
import { testModeDekit } from "./test-mode";
import { formatError } from "./utils";
import { discoverWorkspaces, formatWorkspaceList } from "./workspace";

// Main execution
async function main() {
  try {
    if (process.env[MUXAD_ENV] === "1") {
      // dekit starts muxad in the runner root
      runMuxad(process.cwd(), runnerAt(process.cwd()));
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

    const context = commandContext();

    // exitCode, not exit(), so the process ends once its output reaches a pipe
    if (parsed.clean) {
      process.exitCode = await runClean(context, parsed.yes ?? false);
      return;
    }

    if (parsed.verbCall) {
      const { verb, process: name } = parsed.verbCall;
      process.exitCode = controlProcess(context, verb, name);
      return;
    }

    if (parsed.migrate) {
      process.exitCode = await runMigrate(context, {
        dryRun: parsed.dryRun ?? false,
        yes: parsed.yes ?? false,
      });
      return;
    }

    // We need commands to proceed
    if (parsed.commands.length === 0) {
      showHelp();
      process.exit(0);
    }

    // After the commands that start nothing: an agent that muxa runs as a process reads the other processes with `muxa logs`
    checkNestedExecution();

    process.exit(
      await runStart(parsed, {
        ...context,
        // Test mode changes only what a start does: muxa restart, stop, and start act on the runner
        dekit: context.testMode ? testModeDekit(context.output) : context.dekit,
        forceColor: process.env.FORCE_COLOR,
        skipLogsLineQuestion: Boolean(process.env.MUXA_TEST_SKIP_LOGS_LINE_QUESTION),
      }),
    );
  } catch (error) {
    console.error(`Error: ${formatError(error)}`);
    process.exit(1);
  }
}

/** The one reader of `MUXA_TEST_MODE` */
function commandContext(): CommandContext {
  return {
    cwd: process.cwd(),
    ask: confirm,
    output: console,
    interactive: process.stdin.isTTY === true,
    dekit: realDekit(),
    testMode: process.env.MUXA_TEST_MODE === "true",
  };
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
  muxa clean [-y]                       Delete the log files of every directory where muxa ran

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
                    Run a service of the directory's Docker Compose file, and the services it needs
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
