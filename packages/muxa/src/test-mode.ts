import { unwrittenStartLogFiles } from "./log-dir";
import { type Dekit, type DekitResult, dekitCommandLine, realDekit, stopRunner } from "./runner";
import type { StartFiles } from "./start";
import type { Output } from "./utils";

/** Test mode starts nothing, so a start names its log files and writes neither them nor muxad's files */
export const testModeStartFiles: StartFiles = {
  openLogFiles: (layout, started, limits) => unwrittenStartLogFiles(layout, started, limits),
  startMuxad: () => undefined,
};

/**
 * Test mode's dekit: reads go to the real dekit, so a test can drive a runner it started; each
 * command that changes something is printed. The console stands for a quit: it prints the console
 * and the runner's stop, and every read after it answers as a stopped runner does.
 */
export function testModeDekit(output: Output): Dekit {
  const real = realDekit();
  let quit = false;
  const print = (args: string[]): DekitResult => {
    output.log(`Would execute: ${dekitCommandLine(args)}`);
    return { status: 0, stdout: "", stderr: "" };
  };
  return {
    read: (args) => (quit ? { status: 1, stdout: "", stderr: "" } : real.read(args)),
    run: print,
    spawn: print,
    async attach(args) {
      print(args);
      const [, root] = args as ["-C", string];
      print(stopRunner(root));
      quit = true;
      return { code: 0, signal: null };
    },
    writeConfig(file, yaml) {
      output.log(`Would write ${file}:`);
      output.log(yaml.replace(/\n$/, ""));
    },
  };
}
