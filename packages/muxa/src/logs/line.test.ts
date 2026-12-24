import * as fs from "node:fs";
import * as path from "node:path";
import { createRootDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { afterEach, expect, it } from "vitest";
import { dirLayout } from "@/dir-layout";
import { offerLogsLine } from "./line";

afterEach(deleteCreatedDirs);

const LINE = "For a process's output under muxa, run `muxa logs <process>`.\n";

it.each([
  ["", LINE],
  ["# Shop", `# Shop\n\n${LINE}`],
  ["# Shop\n", `# Shop\n\n${LINE}`],
  ["# Shop\n\n", `# Shop\n\n${LINE}`],
])("adds the line to a CLAUDE.md of %j as a paragraph of its own", async (before, after) => {
  const cwd = createRootDir();
  const file = path.join(cwd, "CLAUDE.md");
  fs.writeFileSync(file, before);
  await offerLogsLine(dirLayout(cwd), async () => true);
  expect(fs.readFileSync(file, "utf8")).toBe(after);
});
