#!/usr/bin/env bun
// Fail on a comment point wrapped over several lines, or with `--write` join it onto one line, in the TypeScript, JavaScript and CSS files git tracks or would track, as the "Line breaks" rule in CLAUDE.md asks. Biome leaves comment text alone, and its GritQL plugins cannot match comments.
//
//   bun checks/lint/wrapped-comments.mjs [--write]
//
// Which line starts a new point, and which files are left alone, is in README.md, "Wrapped comments".

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseSync } from "oxc-parser";

const DIRECTIVE =
  /^(biome-ignore|@ts-(expect-error|ignore|nocheck|check)\b|eslint-(disable|enable)|prettier-ignore|#(end)?region\b|@vite-ignore|@refresh\b)/;
const POINT_START = /^(-|\* |@|\d+[.)]\s)/;
// Commented-out code and a divider line (`// ----`) stay as written.
const CODE_LINE = /^([{}[\]()<]|(const|let|var|import|export|function)\s|[\w$]+: \S+,$)/;
// A line whose text ends a sentence, a code line, a heading between dashes or a link ends its point, so the next line starts a new one, as the points of one comment in this repo follow each other with no blank line between.
const POINT_END = /(?:[.!?:;{}()[\]]|--|https?:\/\/\S*)['"`*_]*$/;

// Strings are matched too, so that a `/*` inside one starts no comment.
const CSS_COMMENT_OR_STRING = /\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g;

function findComments(text, path) {
  if (path.endsWith(".css"))
    return [...text.matchAll(CSS_COMMENT_OR_STRING)]
      .filter(([match]) => match.startsWith("/*"))
      .map(({ 0: match, index }) => ({ type: "Block", start: index, end: index + match.length }));
  const { comments, errors } = parseSync(path, text);
  // Biome reports the file's syntax error, and until it is fixed nobody can tell a comment from text.
  if (errors.length) return [];
  // The parser counts a script's `#!` line as a comment.
  return comments.filter(({ start }) => !text.startsWith("#!", start));
}

function classify(body, content) {
  if (content === "") return "blank";
  if (/^\s/.test(body) || !/[\p{L}\p{N}]/u.test(content) || CODE_LINE.test(content))
    return "preformatted";
  if (DIRECTIVE.test(content)) return "directive";
  if (POINT_START.test(content)) return "start";
  return "text";
}

// One comment line: `contentStart` and `contentEnd` are columns of its text without the comment marks.
function lineItem(line, contentStart, contentEnd, body) {
  const content = line.slice(contentStart, contentEnd).trimEnd();
  return { contentEnd: contentStart + content.length, content, kind: classify(body, content) };
}

function lineCommentRuns(comments, lines, lineOf, starts) {
  const runs = [];
  let run = [];
  let previous;
  for (const comment of comments) {
    if (comment.type !== "Line") continue;
    const line = lineOf(comment.start);
    const column = comment.start - starts[line];
    const text = lines[line];
    if (text.slice(0, column).trim() !== "" || text.startsWith("///", column)) continue;
    if (!previous || previous.line !== line - 1 || previous.column !== column) {
      if (run.length) runs.push(run);
      run = [];
    }
    const raw = text.slice(column + 2);
    const contentStart = column + 2 + (raw.startsWith(" ") ? 1 : 0);
    run.push({ line, ...lineItem(text, contentStart, text.length, text.slice(contentStart)) });
    previous = { line, column };
  }
  if (run.length) runs.push(run);
  return runs;
}

function blockItems(comment, lines, lineOf, starts) {
  const first = lineOf(comment.start);
  const last = lineOf(comment.end - 1);
  if (first === last) return [];
  const closeColumn = comment.end - 2 - starts[last];
  const items = [];
  const starless = [];
  for (let line = first; line <= last; line++) {
    const text = lines[line];
    const end = line === last ? closeColumn : text.length;
    if (line === first) {
      const column = comment.start - starts[first] + 2;
      let start = column + (text.slice(column).match(/^\*+/)?.[0].length ?? 0);
      if (text[start] === " ") start++;
      const item = { line, ...lineItem(text, start, end, "") };
      items.push(item.kind === "text" ? { ...item, kind: "start" } : item);
      continue;
    }
    const indent = text.match(/^\s*/)[0].length;
    if (text.startsWith("*/", indent)) continue;
    if (text[indent] === "*") {
      let start = indent + 1;
      if (text[start] === " ") start++;
      items.push({ line, ...lineItem(text, start, end, text.slice(start, end)) });
    } else {
      const item = { line, indent, ...lineItem(text, indent, end, "") };
      items.push(item);
      if (item.kind !== "blank") starless.push(item);
    }
  }
  const baseIndent = Math.min(...starless.map((item) => item.indent));
  for (const item of starless) if (item.indent > baseIndent) item.kind = "preformatted";
  return items;
}

/**
 * Joins each comment point wrapped over several lines onto its first line.
 * @param {string} text the file's text
 * @param {string} path the file's path, whose ending names its language
 * @returns {{ text: string, wrappedLines: number[] }} the joined text and the 1-based lines that were joined onto the line above
 */
export function joinWrappedComments(text, path) {
  const lines = text.split("\n");
  const starts = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  const lineOf = (index) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= index) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const comments = findComments(text, path);
  const groups = [
    ...lineCommentRuns(comments, lines, lineOf, starts),
    ...comments
      .filter((comment) => comment.type === "Block")
      .map((comment) => blockItems(comment, lines, lineOf, starts)),
  ];
  const removed = new Set();
  const wrappedLines = [];
  for (const items of groups) {
    let open = null;
    let inFence = false;
    let inExample = false;
    for (const item of items) {
      const fence = item.content.trimStart().startsWith("```");
      if (fence || inFence) {
        if (fence) inFence = !inFence;
        open = null;
        continue;
      }
      if (item.content.startsWith("@")) inExample = item.content.startsWith("@example");
      if (inExample) open = null;
      else if (item.kind === "start") open = item;
      else if (item.kind !== "text") open = null;
      else if (!open || POINT_END.test(lines[open.line].slice(0, open.contentEnd))) open = item;
      else {
        lines[open.line] =
          `${lines[open.line].slice(0, open.contentEnd)} ${item.content}${lines[item.line].slice(item.contentEnd).trimEnd()}`;
        open.contentEnd += 1 + item.content.length;
        removed.add(item.line);
        wrappedLines.push(item.line + 1);
      }
    }
  }
  wrappedLines.sort((a, b) => a - b);
  return { text: lines.filter((_, index) => !removed.has(index)).join("\n"), wrappedLines };
}

// Files a tool writes or an upstream update overwrites keep the comments their source gives them.
const NOT_OURS = /(^|\/)(_generated|\.claude\/skills)\/|routeTree\.gen\.ts$/;

if (import.meta.main) {
  const write = process.argv.includes("--write");
  const paths = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8", maxBuffer: Number.POSITIVE_INFINITY },
  ).split("\0");
  let lineCount = 0;
  for (const path of new Set(paths)) {
    if (!/\.([mc]?[jt]s|[jt]sx|css)$/.test(path) || NOT_OURS.test(path) || !existsSync(path))
      continue;
    const { text, wrappedLines } = joinWrappedComments(readFileSync(path, "utf8"), path);
    if (!wrappedLines.length) continue;
    lineCount += wrappedLines.length;
    if (write) writeFileSync(path, text);
    else
      for (const line of wrappedLines)
        console.error(`${path}:${line}: this comment line continues the point on the line above`);
  }
  if (lineCount && write) console.log(`Wrapped comment lines joined: ${lineCount}.`);
  if (lineCount && !write) {
    console.error(
      `\nComment lines that continue the point above them: ${lineCount}. Run \`bun run format:fix\` to join each point onto one line.`,
    );
    process.exit(1);
  }
}
