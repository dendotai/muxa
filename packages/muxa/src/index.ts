#!/usr/bin/env node
import { confirm } from "@den-ai/yeah-no";
import { version as VERSION } from "../package.json";
import { runClean } from "./clean";
import type { CommandContext } from "./command-context";
import { printLog, stdoutLogOutput } from "./logs";
import { runMigrate } from "./migrate";
import { runMuxad } from "./muxad";
import { parseArguments, RESERVED_WORDS } from "./parser";
import { controlProcess } from "./processes";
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

    const parsed = parseArguments(process.argv.slice(2));

    switch (parsed.kind) {
      case "help":
        showHelp();
        process.exit(0);
        break;
      case "version":
        console.log(VERSION);
        process.exit(0);
        break;
      case "workspaces":
        console.log(formatWorkspaceList(discoverWorkspaces()));
        process.exit(0);
        break;
      // clean, verb and migrate set exitCode, not exit(), so the process ends once its output reaches a pipe
      case "clean":
        process.exitCode = await runClean(commandContext(), parsed.yes);
        break;
      case "verb":
        if (parsed.verb === "logs") {
          process.exitCode = await printLog(
            { ...commandContext(), stdout: stdoutLogOutput() },
            parsed.process,
            parsed.follow,
          );
        } else {
          process.exitCode = controlProcess(commandContext(), parsed.verb, parsed.process);
        }
        break;
      case "migrate":
        process.exitCode = await runMigrate(commandContext(), {
          dryRun: parsed.dryRun,
          yes: parsed.yes,
        });
        break;
      case "start": {
        const context = commandContext();
        // After the commands that start nothing: an agent that muxa runs as a process reads the other processes with `muxa logs`
        checkNestedExecution();
        process.exit(
          await runStart(parsed, {
            ...context,
            // Only a start gets test mode's dekit, so muxa restart, stop, and start act on the runner
            dekit: context.testMode ? testModeDekit(context.output) : context.dekit,
            forceColor: process.env.FORCE_COLOR,
            skipLogsLineQuestion: Boolean(process.env.MUXA_TEST_SKIP_LOGS_LINE_QUESTION),
          }),
        );
      }
    }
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
