import { describe, expect, it } from "vitest";
import { sampleFiles } from "./files";
import { highlight, type Token } from "./highlight";

/** The coloured tokens of one line, as `kind:text`. */
function colored(path: string, line: string): string[] {
  const [tokens = []] = highlight(path, line);
  return tokens.filter(({ kind }) => kind).map(({ text, kind }) => `${kind}:${text}`);
}

const textOf = (lines: Token[][]) =>
  lines.map((line) => line.map(({ text }) => text).join("")).join("\n");

describe("highlight", () => {
  it("keeps every character of every file of the sample project", () => {
    for (const { path, text } of sampleFiles) expect(textOf(highlight(path, text))).toBe(text);
  });

  it("returns a line of a file type it does not know as plain text", () => {
    expect(highlight("notes.txt", 'a "b"\n\n1')).toEqual([
      [{ text: 'a "b"' }],
      [],
      [{ text: "1" }],
    ]);
  });

  it("tells a JSON key from a string", () => {
    expect(colored("package.json", '  "dev": "vite",')).toEqual([
      'key:"dev"',
      "punctuation::",
      'string:"vite"',
      "punctuation:,",
    ]);
  });

  it("colours JSON numbers, literals and brackets", () => {
    expect(colored("a.json", '{ "a": [-1.5, true, null] }')).toEqual([
      "punctuation:{",
      'key:"a"',
      "punctuation::",
      "punctuation:[",
      "number:-1.5",
      "punctuation:,",
      "literal:true",
      "punctuation:,",
      "literal:null",
      "punctuation:]",
      "punctuation:}",
    ]);
  });

  it("keeps an escaped quote inside a JSON string", () => {
    expect(colored("a.json", '"say \\"hi\\""')).toEqual(['string:"say \\"hi\\""']);
  });

  it("colours a YAML key, its value and a comment", () => {
    expect(colored("compose.yaml", "# The database")).toEqual(["comment:# The database"]);
    expect(colored("compose.yaml", "  postgres:")).toEqual(["key:postgres", "punctuation::"]);
    expect(colored("compose.yaml", "    image: postgres:18 # pinned")).toEqual([
      "key:image",
      "punctuation::",
      "string:postgres:18",
      "comment:# pinned",
    ]);
    expect(colored("compose.yaml", "    replicas: 2")).toEqual([
      "key:replicas",
      "punctuation::",
      "number:2",
    ]);
  });

  it("colours a YAML list item", () => {
    expect(colored("compose.yaml", '      - "5432:5432"')).toEqual([
      "punctuation:-",
      'string:"5432:5432"',
    ]);
    expect(colored("compose.yaml", "  - true")).toEqual(["punctuation:-", "literal:true"]);
  });

  it("colours TypeScript keywords, strings, numbers and comments", () => {
    expect(colored("server.ts", 'import { createServer } from "node:http"; // the server')).toEqual(
      ["keyword:import", "keyword:from", 'string:"node:http"', "comment:// the server"],
    );
    expect(colored("server.ts", "server.listen(3000, () => {")).toEqual(["number:3000"]);
    expect(colored("server.ts", "const done = format(h1) === undefined;")).toEqual([
      "keyword:const",
      "literal:undefined",
    ]);
  });

  it("leaves two slashes inside a TypeScript string in the string", () => {
    expect(colored("server.ts", 'log("http://localhost:3000");')).toEqual([
      'string:"http://localhost:3000"',
    ]);
  });

  it("colours TSX tag names and not type arguments", () => {
    expect(colored("App.tsx", "      <h1>Corner shop</h1>")).toEqual(["tag:h1", "tag:h1"]);
    expect(colored("App.tsx", "          <li key={id}>")).toEqual(["tag:li"]);
    expect(colored("App.tsx", "  const [a, b] = useState<Product[]>([]);")).toEqual([
      "keyword:const",
    ]);
  });

  it("colours no tag name in a .ts file", () => {
    expect(colored("server.ts", "const a = <T>(value: T) => value;")).toEqual(["keyword:const"]);
  });
});
