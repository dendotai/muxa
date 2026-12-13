import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArguments, shellWords } from "@den-ai/muxa/parser";
import { describe, expect, test } from "vitest";

const contentDir = path.join(import.meta.dirname, "../content/docs");
const pages = [
  "tutorial.mdx",
  ...readdirSync(path.join(contentDir, "guides"))
    .filter((file) => file.endsWith(".mdx"))
    .map((file) => `guides/${file}`),
];

// A command split over lines with `\` counts as one
function muxaCommands(page: string): string[] {
  const mdx = readFileSync(path.join(contentDir, page), "utf8");
  const blocks = [...mdx.matchAll(/```bash\n([\s\S]*?)```/g)].map(([, block]) => block ?? "");
  return blocks
    .flatMap((block) => block.replace(/\\\n\s*/g, "").split("\n"))
    .map((line) => line.trim())
    .filter((line) => line.startsWith("muxa "));
}

describe.each(pages)("the muxa commands of %s", (page) => {
  const commands = muxaCommands(page);

  test.each(commands)("muxa accepts %s", (command) => {
    const words = shellWords(command);
    // A pipe hands muxa's output to the next program, so muxa never reads the words after it
    const pipe = words.indexOf("|");
    const args = words.slice(1, pipe === -1 ? undefined : pipe);
    expect(() => parseArguments(args)).not.toThrow();
  });
});

test.each(pages)("%s holds a muxa command", (page) => {
  expect(muxaCommands(page)).not.toHaveLength(0);
});
