import * as path from "node:path";

// Path to the built muxa executable
export const muxaPath = path.join(import.meta.dirname, "..", "..", "dist", "index.js");

// The Node that runs the tests also starts muxa, so coverage counts the muxa processes
export const muxaRuntime = process.execPath;

// Path to test fixtures
export const fixturesPath = path.join(import.meta.dirname, "..", "fixtures");

// Only stops a muxa that hangs; below the 5000 ms that Vitest gives a test
export const DEFAULT_TIMEOUT = 4000;

// Platform mocking
export function mockPlatform(platform: NodeJS.Platform): () => void {
  const original = process.platform;
  Object.defineProperty(process, "platform", {
    value: platform,
    configurable: true,
  });
  return () => {
    Object.defineProperty(process, "platform", {
      value: original,
      configurable: true,
    });
  };
}
