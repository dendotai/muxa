import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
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
  writeFileSync(
    generatedFile,
    `// Written by scripts/build-time-tokens.ts.
import type { Token } from "./token";

export const buildTimeTokens: Partial<Record<string, Token[][]>> = ${JSON.stringify(tokens)};
`,
  );
}

if (import.meta.main) writeBuildTimeTokens();
