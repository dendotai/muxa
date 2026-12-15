import * as os from "node:os";
import type { CommandContext } from "./command-context";
import { type DirLayout, dirLayout } from "./dir-layout";
import { listText } from "./list-text";
import { type EndedProcess, joinMuxad, type MuxadHandle } from "./muxad";
import { type AttachResult, dirRunners, type Runner } from "./runner";
import { formatError, type Output, shellExitCode } from "./utils";

/**
 * `muxa` with no arguments: open the screen of the processes that run in the directory, and return
 * muxa's exit code, or undefined where it has no screen to open: no process is there, no terminal, or
 * muxa runs inside its own screen
 */
export async function openRunningScreen({
  cwd,
  dekit,
  interactive,
  output,
}: CommandContext): Promise<number | undefined> {
  if (!interactive || process.env.MUXA_RUNNING) return undefined;
  const layout = dirLayout(cwd);
  const runner = dirRunners(layout, dekit).find((each) => each.processes()?.length);
  if (!runner) return undefined;
  return showScreen(runner, joinMuxad(runner.root, process.pid), layout, output);
}

/**
 * Open the screen of a runner, print what there is to report once it closes, and return muxa's exit
 * code. `muxad` has the record of this screen, or is undefined in test mode.
 */
export async function showScreen(
  runner: Runner,
  muxad: MuxadHandle | undefined,
  layout: DirLayout,
  output: Output,
): Promise<number> {
  let attached: AttachResult;
  try {
    attached = await runner.attach();
  } catch (error) {
    output.error(`Failed to start dekit: ${formatError(error)}`);
    return 1;
  } finally {
    muxad?.closeScreen();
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
