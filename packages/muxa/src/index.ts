#!/usr/bin/env node
import { confirm } from "@den-ai/yeah-no";
import { version as VERSION } from "../package.json";
import { runClean } from "./clean";
import type { CommandContext } from "./command-context";
import { runDryRun } from "./dry-run";
import { printLog, stdoutLogOutput } from "./logs";
import { runMigrate } from "./migrate";
import { runMuxad } from "./muxad";
import { optionsHelp } from "./options";
import { parseArguments, RESERVED_WORDS } from "./parser";
import { controlProcess } from "./processes";
import { MUXAD_ENV, realDekit, runnerAt } from "./runner";
import { openRunningScreen } from "./screen";
import { checkNestedExecution, realStartFiles, runStart } from "./start";
import { TCP_READY_OPTION, tcpAnswers } from "./tcp-ready";
import { testModeDekit, testModeStartFiles } from "./test-mode";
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

    if (process.argv[2] === TCP_READY_OPTION) {
      // A first argument, not a variable as for muxad: a ready check in dekit.yaml takes no `env`
      process.exit((await tcpAnswers(process.argv[3] ?? "")) ? 0 : 1);
    }

    const parsed = parseArguments(process.argv.slice(2));

    switch (parsed.kind) {
      case "help": {
        const code =
          process.argv.length === 2 ? await openRunningScreen(commandContext()) : undefined;
        if (code === undefined) showHelp();
        process.exit(code ?? 0);
        break;
      }
      case "version":
        console.log(VERSION);
        process.exit(0);
        break;
      case "workspaces":
        console.log(formatWorkspaceList(discoverWorkspaces()));
        process.exit(0);
        break;
      // clean, verb, migrate and a dry run set exitCode, not exit(), so the process ends once its output reaches a pipe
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
          process.exitCode = await controlProcess(commandContext(), parsed.verb, parsed.process);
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
        if (parsed.dryRun) {
          process.exitCode = runDryRun(parsed, context);
          break;
        }
        // After the commands that start nothing: an agent that muxa runs as a process reads the other processes with `muxa logs`
        checkNestedExecution();
        process.exit(
          await runStart(parsed, {
            ...context,
            // Only a start gets test mode's dekit, so muxa restart, stop, and start act on the runner
            dekit: context.testMode ? testModeDekit(context.output) : context.dekit,
            startFiles: context.testMode ? testModeStartFiles : realStartFiles,
            forceColor: process.env.FORCE_COLOR,
            // A No would write the declined file into the test's directory
            skipLogsLineQuestion:
              Boolean(process.env.MUXA_TEST_SKIP_LOGS_LINE_QUESTION) || !context.interactive,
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
    testMode: Boolean(process.env.MUXA_TEST_MODE),
  };
}

function showHelp() {
  console.log(`muxa ${VERSION} - Run multiple processes with monorepo awareness

Usage:
  muxa                                  Open the screen of the processes that run here
  muxa [commands...]                    Run commands in parallel
  muxa -c <command> [name] ...          Run arbitrary commands
  muxa -s <package> <script> [name] ... Run package.json scripts
  muxa -w <package> <command> [name] ...Run commands in workspace context
  muxa -d <service> [name] ...          Run Docker Compose services
  muxa -i [KEY=value ...] <image> [name] ...
                                        Run Docker images
  muxa --dry-run <any of these>         Show what would start, and start nothing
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

${optionsHelp()}

Reserved words:
  ${RESERVED_WORDS.join(", ")}
  To run a program with one of these names, use -c: muxa -c logs

Environment:
  MUXA_DEBUG=1      Enable debug output`);
}

// Run main
main();
