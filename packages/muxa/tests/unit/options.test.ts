import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OPTIONS, type OptionName, optionOf } from "@/options";
import { parseArguments } from "@/parser";

/** A command line for each option, with the option in `{}`; a new option fails the typecheck until it has one */
const USES: Record<OptionName, string[]> = {
  "--command": ["{}", "npm run dev", "api"],
  "--script": ["{}", "backend", "dev", "api"],
  "--workspace": ["{}", "mobile", "npx expo start", "expo"],
  "--docker-compose": ["{}", "postgres", "db"],
  "--image": ["{}", "POSTGRES_PASSWORD=password", "postgres:16", "db"],
  "--kill-others": ["{}", "npm run server", "npm run e2e"],
  "--dep": ["-c", "npm run dev", "web", "-c", "npm run api", "api", "{}", "web"],
  "--ready": ["-c", "npm run dev", "web", "{}", "tcp:3000"],
  "--follow": ["logs", "web", "{}"],
  "--dry-run": ["migrate", "{}"],
  "--yes": ["clean", "{}"],
  "--help": ["-c", "npm test", "{}"],
  "--version": ["{}"],
};

const parsedOrError = (argv: string[]) => {
  try {
    return parseArguments(argv);
  } catch (error) {
    return { error: String(error) };
  }
};

const words = OPTIONS.flatMap((option): string[] =>
  option.short ? [option.short, option.long] : [option.long],
);

describe("the options table", () => {
  it.each(words)("parseArguments accepts %s", (word) => {
    const option = optionOf(word);
    if (!option) throw new Error(`no option ${word}`);
    const argv = USES[option].map((arg) => (arg === "{}" ? word : arg));
    const without = USES[option].filter((arg) => arg !== "{}");
    // The option changes what the command line parses to, so the parser read it
    expect(parseArguments(argv)).not.toEqual(parsedOrError(without));
  });

  it("holds every option word the parser names", () => {
    const source = readFileSync(new URL("../../src/parser.ts", import.meta.url), "utf8");
    const named = [...source.matchAll(/["'`](--?[A-Za-z][\w-]*)["'`]/g)].map((match) => match[1]);
    expect(named.filter((word) => !word || !words.includes(word))).toEqual([]);
  });
});
