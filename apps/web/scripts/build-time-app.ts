import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { compileApp } from "../src/sample-project/compile-app";
import { sampleFiles } from "../src/sample-project/files";
import { createPreview } from "../src/sample-project/preview";
import { staticPage } from "../src/sample-project/static-page";

const generatedFile = fileURLToPath(
  new URL("../src/sample-project/build-time-app.gen.ts", import.meta.url),
);

/**
 * Compiles the shop of the sample project, `web/src/App.tsx` with the files it imports, and writes
 * the scripts and the HTML of its first page as a module, so the page shows the shop with no compiler. The `generate` script runs it,
 * and Vitest does as a global setup.
 */
export default async function writeBuildTimeApp() {
  const texts = new Map(sampleFiles.map(({ path, text }) => [path, text]));
  const compiled = compileApp((path) => texts.get(path));
  if ("error" in compiled) {
    const { file, line, column, message } = compiled.error;
    throw new Error(`${[file, line, column].filter(Boolean).join(":")}: ${message}`);
  }
  const preview = createPreview({
    running: () => ({ api: true, web: true, database: true }),
    print: () => {},
  });
  const page = await staticPage(compiled.script, preview);
  if ("error" in page) throw new Error(`The shop's first page: ${page.error.message}`);
  writeFileSync(
    generatedFile,
    `// Written by scripts/build-time-app.ts.
import type { AppScript } from "./run-app";

export const buildTimeApp: { script: AppScript; firstPage: string } = ${JSON.stringify({
      script: compiled.script,
      firstPage: page.html,
    })};
`,
  );
}

if (import.meta.main) await writeBuildTimeApp();
