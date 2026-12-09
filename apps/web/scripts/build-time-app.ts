import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { compileApp } from "../src/sample-project/compile-app";
import { sampleFiles } from "../src/sample-project/files";
import { createPreview } from "../src/sample-project/preview";
import { appPath } from "../src/sample-project/run-app";
import { staticPage } from "../src/sample-project/static-page";

const generatedFile = fileURLToPath(
  new URL("../src/sample-project/build-time-app.gen.ts", import.meta.url),
);

/**
 * Compiles `web/src/App.tsx` of the sample project and writes the script and the HTML of its first
 * page as a module, so the page shows the shop with no compiler. The `generate` script runs it,
 * and Vitest does as a global setup.
 */
export default async function writeBuildTimeApp() {
  const source = sampleFiles.find(({ path }) => path === appPath)?.text ?? "";
  const compiled = compileApp(source);
  if ("error" in compiled) throw new Error(`${appPath}: ${compiled.error.message}`);
  const preview = createPreview({
    running: () => ({ api: true, web: true, database: true }),
    print: () => {},
  });
  const page = await staticPage(compiled.code, preview);
  if ("error" in page) throw new Error(`${appPath}: ${page.error.message}`);
  writeFileSync(
    generatedFile,
    `// Written by scripts/build-time-app.ts.
export const buildTimeApp: { code: string; firstPage: string } = ${JSON.stringify({
      code: compiled.code,
      firstPage: page.html,
    })};
`,
  );
}

if (import.meta.main) await writeBuildTimeApp();
