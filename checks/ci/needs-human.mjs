#!/usr/bin/env bun
// Label the PR `needs-human` and comment the reasons, when a check of the PR found something that waits on the user's decision.
//
//   PR=<number> bun checks/ci/needs-human.mjs <folder>
//
// Each such check writes one Markdown file into the folder; with no file, or only empty ones, the PR stays as it is.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [folder] = process.argv.slice(2);
const pr = process.env.PR;
const reasons = existsSync(folder)
  ? readdirSync(folder)
      .sort()
      .map((file) => readFileSync(join(folder, file), "utf8").trim())
      .filter(Boolean)
  : [];
if (!reasons.length) process.exit(0);

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" });
const body = reasons.join("\n\n");
gh("pr", "edit", pr, "--add-label", "needs-human");
// Each push to the PR runs the checks again, and the same reasons get one comment.
if (!gh("pr", "view", pr, "--json", "comments", "--jq", ".comments[].body").includes(body)) {
  gh("pr", "comment", pr, "--body", body);
}
