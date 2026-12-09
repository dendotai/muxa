import { describe, expect, it } from "vitest";
import { buildTimeTokens } from "./build-time-tokens.gen";
import { sampleFiles } from "./files";
import { highlight, loadHighlighter, type Token } from "./highlight";

const textOf = (lines: Token[][]) =>
  lines.map((line) => line.map(({ text }) => text).join("")).join("\n");

/** The colour of the token of a one-line text that holds the given part. */
function colorOf(path: string, line: string, part: string): string | undefined {
  const token = highlight(path, line)[0]?.find(({ text }) => text.includes(part));
  expect(token, `a token with ${part}`).toBeDefined();
  return token?.color;
}

const rootPackage = sampleFiles.find(({ path }) => path === "package.json");

describe("the build-time tokens", () => {
  it("keep every character of every file of the sample project", () => {
    for (const { path, text } of sampleFiles)
      expect(textOf(buildTimeTokens[path] ?? [])).toBe(text);
  });

  it("hold the dev script of the root package.json, in a colour", () => {
    const devLine = buildTimeTokens["package.json"]?.find((line) =>
      line.some(({ text }) => text === '"dev"'),
    );
    expect(devLine?.map(({ text }) => text).join("")).toContain(
      "muxa -s api dev -s web dev -c 'docker compose up postgres' db",
    );
    expect(devLine?.some(({ color }) => color)).toBe(true);
  });
});

// In this order: the first two run before the highlighter has loaded.
describe("highlight", () => {
  it("gives an unchanged file its build-time tokens with no highlighter", () => {
    expect(highlight("package.json", rootPackage?.text ?? "")).toBe(
      buildTimeTokens["package.json"],
    );
  });

  it("gives an edited text as plain lines until the highlighter has loaded", () => {
    expect(highlight("package.json", '{\n\n  "a": 1 }')).toEqual([
      [{ text: "{" }],
      [],
      [{ text: '  "a": 1 }' }],
    ]);
  });

  it("colours a JSON key and a JSON string differently", async () => {
    await loadHighlighter();
    const line = '{ "dev": "vite" }';
    const key = colorOf("package.json", line, '"dev"');
    const string = colorOf("package.json", line, '"vite"');
    expect(key).toMatch(/^#[0-9a-f]{6}$/);
    expect(string).toMatch(/^#[0-9a-f]{6}$/);
    expect(key).not.toBe(string);
  });

  it("colours a TSX tag and a string differently", async () => {
    await loadHighlighter();
    const line = '<a href="/docs">Docs</a>';
    const tag = colorOf("App.tsx", line, "a");
    const string = colorOf("App.tsx", line, '"/docs"');
    expect(tag).toMatch(/^#[0-9a-f]{6}$/);
    expect(string).toMatch(/^#[0-9a-f]{6}$/);
    expect(tag).not.toBe(string);
  });

  it("leaves text in the theme's own text colour and blank text with no colour", async () => {
    await loadHighlighter();
    expect(colorOf("server.ts", "const a = { b };", "{")).toBeUndefined();
    expect(highlight("compose.yaml", "    ")).toEqual([[{ text: "    " }]]);
  });

  it("keeps every character of an edited file of each type", async () => {
    await loadHighlighter();
    for (const { path, text } of sampleFiles) {
      const edited = `${text}\n\n  // "edited" <b>\n`;
      expect(textOf(highlight(path, edited))).toBe(edited);
    }
  });

  it("returns a file type with no grammar as plain lines", async () => {
    await loadHighlighter();
    expect(highlight("notes.txt", 'a "b"\n\n1')).toEqual([
      [{ text: 'a "b"' }],
      [],
      [{ text: "1" }],
    ]);
  });
});
