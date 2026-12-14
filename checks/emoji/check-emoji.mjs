#!/usr/bin/env bun
// Fail on an emoji in a Markdown or MDX file of the repo.
//
//   bun checks/emoji/check-emoji.mjs
//
// The files are those git tracks or would add, so a new file fails before its first commit. An emoji is an RGI emoji sequence (a flag, a keycap and a joined sequence included); a text symbol such as © or → is none.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const EMOJI = /\p{RGI_Emoji}/gv;

const files = execFileSync(
  "git",
  [
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    "--deduplicate",
    "--",
    "*.md",
    "*.mdx",
  ],
  { encoding: "utf8" },
)
  .split("\n")
  // A tracked file deleted from disk is still in the index
  .filter((file) => file && existsSync(file));

const found = [];
for (const file of files) {
  readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, index) => {
      for (const match of line.matchAll(EMOJI)) {
        const column = [...line.slice(0, match.index)].length + 1;
        found.push(`${file}:${index + 1}:${column}: ${match[0]}`);
      }
    });
}

if (found.length) {
  console.error(
    `${found.join("\n")}\n\nThe docs hold no emoji: replace each one above with words.`,
  );
  process.exit(1);
}
