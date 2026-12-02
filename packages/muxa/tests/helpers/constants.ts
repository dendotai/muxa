import * as path from "node:path";

// Path to the built muxa executable
export const muxaPath = path.join(import.meta.dirname, "..", "..", "dist", "index.js");

// The Node that runs the tests also starts muxa, so coverage counts the muxa processes
export const muxaRuntime = process.execPath;

// Path to test fixtures
export const fixturesPath = path.join(import.meta.dirname, "..", "fixtures");

// Only stops a muxa that hangs; below the 5000 ms that Vitest gives a test
export const DEFAULT_TIMEOUT = 4000;
export const QUICK_TIMEOUT = 4000;
export const FIXTURE_TIMEOUT = 4000;

// Test environment variables - ALWAYS use test mode, which starts no dekit
export const TEST_ENV = {
  MUXA_TEST_MODE: "true",
};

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

// Environment mocking
export function withEnv(
  env: Record<string, string>,
  fn: () => void | Promise<void>,
): void | Promise<void> {
  const original = { ...process.env };
  Object.assign(process.env, env);

  const cleanup = () => {
    for (const key in process.env) {
      if (!(key in original)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, original);
  };

  try {
    const result = fn();
    if (result instanceof Promise) {
      return result.finally(cleanup);
    }
    cleanup();
    return result;
  } catch (error) {
    cleanup();
    throw error;
  }
}
