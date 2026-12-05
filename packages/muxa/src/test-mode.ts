import { type Dekit, type DekitResult, dekitCommandLine, realDekit } from "./runner";

/** `MUXA_TEST_MODE=true`: a start prints what it would do, and starts nothing */
export function isTestMode(): boolean {
  return process.env.MUXA_TEST_MODE === "true";
}

/**
 * Test mode's dekit: reads go to the real dekit, so a test can drive a runner it started; each
 * command that changes something is printed, and the console ends muxa.
 */
export function testModeDekit(): Dekit {
  const real = realDekit();
  const print = (args: string[]): DekitResult => {
    console.log(`Would execute: ${dekitCommandLine(args)}`);
    return { status: 0, stdout: "", stderr: "" };
  };
  return {
    startsProcesses: false,
    read: real.read,
    run: print,
    spawn: print,
    async attach(args) {
      print(args);
      print(["-C", args[1] ?? "", "runner", "stop"]);
      process.exit(0);
    },
    writeConfig(file, yaml) {
      console.log(`Would write ${file}:`);
      process.stdout.write(yaml);
    },
  };
}
