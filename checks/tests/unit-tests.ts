import { join } from "node:path";

export type Exception = {
  /** The code only connects parts, or it needs a real outside service. No other reason counts. */
  reason: "connects parts" | "needs an outside service";
  /** The file of the HTTP or browser test that covers the code, relative to the workspace. */
  test: string;
  /** Exactly what no unit test runs. */
  lines?: number;
  functions?: number;
  branches?: number;
};

export type ExpectedWarning = {
  /** A part of the line, long enough to match no other warning. */
  text: string;
  /** Why the tests print it, and why it is no fault. */
  reason: string;
};

type Options = {
  /** Globs of the source files that count. */
  source?: string[];
  /** Built files that tests start in place of their source. The source map of each one turns what ran into lines of `source`. */
  built?: string[];
  /** Globs of files that do not count: generated files. */
  leftOut?: string[];
  /** One line per file, named by its path in the workspace. The list only gets shorter: a longer one waits for an explicit yes on the PR. */
  exceptions?: Record<string, Exception>;
};

const NEVER_SOURCE = [
  "**/node_modules/**",
  "**/coverage/**",
  "**/dist/**",
  // A build holds source maps, so Vitest would add the code of an older build to the files in `src/`.
  "**/.cloudflare/**",
  "**/e2e/**",
  "**/_generated/**",
  "**/*.d.ts",
  "**/*.gen.ts",
  "**/*.test.*",
  "**/*.spec.*",
  "**/*.fixture.*",
  "**/*.stub.*",
  "**/*.sample.*",
  "**/*.config.*",
  "**/vitest.setup.*",
];

/** For every project. A test that takes a second alone can pass the default of 5 seconds when other work shares the machine. */
export const TEST_TIMEOUT_MS = 30_000;

/** For every project, because Vitest hands a project none of the root's `setupFiles` and `provide`: a `console.warn` or `console.error` that `expected` does not list fails its test (README.md, "A warning in a test"). */
export const failOnWarnings = (expected: ExpectedWarning[] = []) => ({
  setupFiles: [join(import.meta.dirname, "vitest.setup.ts")],
  provide: { expectedWarnings: expected.map(({ text }) => text) },
});

/** The part of a Vitest config that the whole repo shares: 100% of the code, and one temporary directory per run (README.md). */
export function unitTests({
  source = ["**/*.{js,jsx,mjs,ts,tsx}"],
  built = [],
  leftOut = [],
  exceptions = {},
}: Options = {}) {
  const exclude = [...NEVER_SOURCE, ...leftOut];
  return {
    globalSetup: [join(import.meta.dirname, "one-temporary-directory.ts")],
    // By default the workspaces share one cache, and a run that empties it after an install fails the runs beside it.
    fsModuleCachePath: "node_modules/.vitest-cache",
    coverage: {
      provider: "v8" as const,
      include: [...source, ...built],
      // Coverage takes `dist/` out by itself, which would take out `built` too; `source` names no `dist/`.
      exclude: exclude.filter((glob) => built.length === 0 || glob !== "**/dist/**"),
      // A source map can name files outside `source`, such as the libraries in the bundle.
      excludeAfterRemap: true,
      // A script that a test starts with Node counts too.
      autoAttachSubprocess: true,
      // Vitest passes the options to a reporter of its own path too, and its types allow them only for the built-in names.
      reporter: [
        [
          join(import.meta.dirname, "full-coverage-reporter.mjs"),
          { include: source, exclude, exceptions },
        ],
      ] as unknown as [string][],
    },
  };
}
