import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { joinWrappedComments } from "./wrapped-comments.mjs";

const ROOT = join(import.meta.dirname, "../..");
const SCRIPT = join(import.meta.dirname, "wrapped-comments.mjs");

function expectJoined(before, after, wrappedLines, path = "a.tsx") {
  const result = joinWrappedComments(before.join("\n"), path);
  expect(result.text).toBe(after.join("\n"));
  expect(result.wrappedLines).toEqual(wrappedLines);
}

function expectUnchanged(lines, path = "a.tsx") {
  expectJoined(lines, lines, [], path);
}

describe("// runs", () => {
  test("joins a point wrapped over several lines", () => {
    expectJoined(
      ["  // The editor soft-wraps,", "  // so a point stays", "  // on one line.", "  run();"],
      ["  // The editor soft-wraps, so a point stays on one line.", "  run();"],
      [2, 3],
    );
  });

  test("a blank comment line keeps two points apart", () => {
    expectUnchanged(["// First point", "//", "// second point"]);
  });

  test("a line that ends a sentence, a code line or a link ends its point", () => {
    expectUnchanged([
      "// Default-deny route gate: every path is protected.",
      "// Keep the public surface tight — a route here is open to anyone.",
      "// Is it public?",
      "// Two steps:",
      "// see https://example.com/docs",
      "// const old = run();",
      "// next();",
    ]);
  });

  test("a list item starts a point, and its wrapped rest joins it", () => {
    expectJoined(
      [
        "// Points:",
        "// - one that is",
        "//   not wrapped",
        "// - two that",
        "// wraps",
        "// 1. three",
      ],
      ["// Points:", "// - one that is", "//   not wrapped", "// - two that wraps", "// 1. three"],
      [5],
    );
  });

  test("a directive line stands alone", () => {
    expectUnchanged([
      "// Why the rule is off here.",
      "// biome-ignore lint/style/noNonNullAssertion: set above",
      "// @ts-expect-error the type lags the runtime",
      "// eslint-disable-next-line",
      "run();",
    ]);
  });

  test("commented-out code and a divider line are kept as written", () => {
    expectUnchanged([
      "// TODO: replace with the project's handle",
      "// { name: 'twitter:creator', content: '@ada' },",
      "// { name: 'twitter:site', content: '@ada' },",
      "// borderWidth: 1,",
      "// borderColor: gray,",
      "// const old = run(a,",
      "// ---------------------------------------------",
      "// Border widths",
    ]);
  });

  test("a heading between dashes stays apart from the text under it", () => {
    expectUnchanged(["// --- the first run ---", "// It has no session yet."]);
  });

  test("an indented line is kept as written", () => {
    expectUnchanged(["// Usage:", "//", "//   bun x.mjs [--warn]", "//   --warn   exit 0"]);
  });

  test("a fenced block is kept as written", () => {
    expectUnchanged(["// Example:", "// ```", "// a", "// b", "// ```"]);
  });

  test("runs at another indent, triple-slash lines and trailing comments stay apart", () => {
    expectUnchanged([
      '/// <reference types="vite/client" />',
      '/// <reference types="bun" />',
      "run(); // a trailing note",
      "// an own-line note",
      "if (x) {",
      "  // inner",
      "}",
      "// outer",
    ]);
  });
});

describe("/* */ blocks", () => {
  test("joins a JSDoc point and keeps its tags apart", () => {
    expectJoined(
      [
        "/**",
        " * Reads the file",
        " * and parses it.",
        " *",
        " * @param path the file to read,",
        " *   relative to the root",
        " * @returns the parsed value",
        " */",
      ],
      [
        "/**",
        " * Reads the file and parses it.",
        " *",
        " * @param path the file to read,",
        " *   relative to the root",
        " * @returns the parsed value",
        " */",
      ],
      [3],
    );
  });

  test("a block on one line, and the empty and indented lines of one with no stars, stay", () => {
    expectUnchanged(["/* one */", "/* two", "", "   three", "     four", "*/"]);
  });

  test("joins a point whose lines have no space after the star", () => {
    expectJoined(
      ["/**A note", " *that ends here", " */"],
      ["/**A note that ends here", " */"],
      [2],
    );
  });

  test("a divider on the opening line stays apart from the heading under it", () => {
    expectUnchanged(["/* ======", "   Buttons", "   ====== */", "a { color: red; }"], "a.css");
  });

  test("the code of an @example stays, and the tag after it is joined again", () => {
    expectJoined(
      [
        "/**",
        " * @example",
        " * names.first",
        " * names.last",
        " * @returns the names",
        " * in order",
        " */",
      ],
      [
        "/**",
        " * @example",
        " * names.first",
        " * names.last",
        " * @returns the names in order",
        " */",
      ],
      [6],
    );
  });

  test("joins text that starts on the opening line and ends on the closing one", () => {
    expectJoined(
      ["/* A note", "   that ends here */", "run();"],
      ["/* A note that ends here */", "run();"],
      [2],
    );
  });

  test("joins a wrapped point in a CSS file", () => {
    expectJoined(
      ["/* Tailwind reads", " * this file. */", "a { color: red; }"],
      ["/* Tailwind reads this file. */", "a { color: red; }"],
      [2],
      "a.css",
    );
  });
});

describe("a file that is not plain code", () => {
  test("keeps a script's first line apart from the comment under it", () => {
    expectUnchanged(["#!/usr/bin/env bun", "// Builds the app."]);
  });

  test("keeps its comments while it has a syntax error", () => {
    expectUnchanged(["// one", "// two", "const = 1;"]);
  });
});

describe("text that only looks like a comment", () => {
  test("is left alone in the text of a page", () => {
    expectUnchanged(["const page = (", "  <p>", "    // not a", "    // comment", "  </p>", ");"]);
  });

  test("is left alone in a string of a CSS file", () => {
    expectUnchanged(['a { content: "/*"; }', "b { color: red; }", 'c { content: "*/"; }'], "a.css");
  });

  test("is left alone in strings, template literals and regular expressions", () => {
    expectUnchanged([
      'const globs = ["apps/*", "packages/*"];',
      "const page = `",
      "  // not a comment",
      "  // either",
      "  /* nor this",
      "  */",
      "`;",
      "const slash = /[/*]/;",
      "const half = total / 2; // a trailing note",
      "// an own-line note",
    ]);
  });

  test("CSS has no line comments", () => {
    expectUnchanged(["a { background: url(https://example.com/a.png); }", "// b", "// c"], "a.css");
  });
});

function scratchRepo(files) {
  const dir = mkdtempSync(join(tmpdir(), "wrapped-comments-"));
  spawnSync("git", ["init", "-q"], { cwd: dir });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

function run(dir, args = []) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: "utf8" });
}

describe("the script", () => {
  const files = {
    "src/a.ts": "// one\n// two\nrun();\n",
    "src/b.css": "/* one\n   two */\n",
    "src/clean.ts": "// one two\n",
    "apps/docs/src/_generated/api.d.ts": "// made\n// by a tool\n",
  };

  test("without --write, fails and names each wrapped line, and leaves the files alone", () => {
    const dir = scratchRepo(files);
    try {
      const result = run(dir);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("src/a.ts:2");
      expect(result.stderr).toContain("src/b.css:2");
      expect(result.stderr).not.toContain("clean.ts");
      expect(result.stderr).not.toContain("_generated");
      expect(readFileSync(join(dir, "src/a.ts"), "utf8")).toBe(files["src/a.ts"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("with --write, joins the comments and passes", () => {
    const dir = scratchRepo(files);
    try {
      expect(run(dir, ["--write"]).status).toBe(0);
      expect(readFileSync(join(dir, "src/a.ts"), "utf8")).toBe("// one two\nrun();\n");
      expect(readFileSync(join(dir, "src/b.css"), "utf8")).toBe("/* one two */\n");
      expect(readFileSync(join(dir, "apps/docs/src/_generated/api.d.ts"), "utf8")).toBe(
        files["apps/docs/src/_generated/api.d.ts"],
      );
      expect(run(dir).status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("runs in the root lint and format:fix scripts", () => {
    const { scripts } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    expect(scripts.lint).toContain("bun run lint:comments");
    expect(scripts["lint:comments"]).toBe("bun checks/lint/wrapped-comments.mjs");
    expect(scripts["format:fix"]).toContain("bun checks/lint/wrapped-comments.mjs --write");
  });
});
