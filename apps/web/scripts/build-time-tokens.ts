import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { concurrentlyCommand } from "../src/runners/concurrently";
import { writeDevScript } from "../src/sample-project/dev-script";
import { sampleFiles } from "../src/sample-project/files";
import { shikiTokens } from "../src/sample-project/shiki-tokens";

const generatedFile = fileURLToPath(
  new URL("../src/sample-project/build-time-tokens.gen.ts", import.meta.url),
);

/**
 * Writes the coloured tokens of every file of the sample project as a module, so the page shows
 * them with no highlighter. The `generate` script runs it, and Vitest does as a global setup.
 */
export default function writeBuildTimeTokens() {
  const tokens = Object.fromEntries(
    sampleFiles.map(({ path, text }) => [path, shikiTokens(path, text)]),
  );
  // The text the tour gives the root package.json, which no visitor typed, so no highlighter is loaded for it.
  const rootPackageJson = sampleFiles.find(({ path }) => path === "package.json")?.text ?? "";
  const underConcurrently = writeDevScript(rootPackageJson, concurrentlyCommand) ?? "";
  const tourTokens = { [underConcurrently]: shikiTokens("package.json", underConcurrently) };
  writeFileSync(
    generatedFile,
    `// Written by scripts/build-time-tokens.ts.
import type { Token } from "./token";

export const buildTimeTokens: Partial<Record<string, Token[][]>> = ${JSON.stringify(tokens)};

/** By the text of the root package.json that the tour writes. */
export const buildTimeTourTokens: Partial<Record<string, Token[][]>> = ${JSON.stringify(tourTokens)};
`,
  );
}

if (import.meta.main) writeBuildTimeTokens();
