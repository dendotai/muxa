import type { Dekit } from "./runner";
import type { Ask, Output } from "./utils";

/** What a command reads from outside muxa; the entry point builds it, and a unit test its own */
export interface CommandContext {
  cwd: string;
  ask: Ask;
  output: Output;
  /** Whether a person can answer a question: stdin is a terminal */
  interactive: boolean;
  /** The real dekit or a test's; in test mode, a start gets `testModeDekit` in its place */
  dekit: Dekit;
  /** `MUXA_TEST_MODE`: a command prints each command it would run in place of running it */
  testMode: boolean;
}
