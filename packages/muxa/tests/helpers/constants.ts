import * as path from "node:path";

// Path to the built muxa executable
export const muxaPath = path.join(import.meta.dirname, "..", "..", "dist", "index.js");

// The Node that runs the tests also starts muxa, so coverage counts the muxa processes
export const muxaRuntime = process.execPath;

// For a muxa that a test ends with a signal: a process that a signal ends writes no coverage, and one that exits does
export const exitOnSignal = {
  NODE_OPTIONS:
    "--import=data:text/javascript,['SIGINT','SIGTERM'].forEach(s=>process.on(s,()=>process.exit()))",
};

// Path to test fixtures
export const fixturesPath = path.join(import.meta.dirname, "..", "fixtures");

// Only stops a muxa that hangs; below the time that Vitest gives a test (`TEST_TIMEOUT_MS` in checks/tests/unit-tests.ts)
export const DEFAULT_TIMEOUT = 20_000;
