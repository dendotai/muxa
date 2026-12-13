import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArguments, shellWords } from "@den-ai/muxa/parser";
import { describe, expect, test } from "vitest";

const contentDir = path.join(import.meta.dirname, "../content/docs");
const pages = [
  "tutorial.mdx",
  ...["guides", "explanation"].flatMap((section) =>
    readdirSync(path.join(contentDir, section))
      .filter((file) => file.endsWith(".mdx"))
      .map((file) => `${section}/${file}`),
  ),
];

// The commands of the explainers, the lines of `bash` blocks, where a command split over lines with `\` counts as one, the
// `package.json` scripts of `json` blocks, and the table cells that are one code span. A code span
// inside a sentence names a command without its arguments (`muxa logs`), so it is left out.
function muxaCommands(page: string): string[] {
  const mdx = readFileSync(path.join(contentDir, page), "utf8");
  const bashLines = [...mdx.matchAll(/```bash\n([\s\S]*?)```/g)]
    .flatMap(([, block]) => (block ?? "").replace(/\\\n\s*/g, "").split("\n"))
    .map((line) => line.trim());
  const scripts = [...mdx.matchAll(/```json\n([\s\S]*?)```/g)].flatMap(([, block]) =>
    Object.values(
      (JSON.parse(block ?? "{}") as { scripts?: Record<string, string> }).scripts ?? {},
    ),
  );
  const explainers = [
    ...mdx.matchAll(/<CommandExplainer command=(?:"([^"]*)"|\{`([^`]*)`\})/g),
  ].map(([, quoted, template]) => quoted ?? template ?? "");
  const tableCells = mdx
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .flatMap((row) => row.split("|").map((cell) => cell.trim()))
    .flatMap((cell) => cell.match(/^`([^`]+)`$/)?.[1] ?? []);
  return [...bashLines, ...scripts, ...tableCells, ...explainers].filter((command) =>
    command.startsWith("muxa "),
  );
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
