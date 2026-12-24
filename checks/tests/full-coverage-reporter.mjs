import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { amount, countedFiles, KINDS } from "./counted-files.mjs";

export const REASONS = ["connects parts", "needs an outside service"];
const SKIP_COMMENT = /\b(v8|c8|istanbul) ignore\b/;

const unique = (numbers) => [...new Set(numbers)].sort((a, b) => a - b);

const placeOf = ({ start }) => `${start.line}:${start.column}`;

/** What no test runs, as the line numbers of each kind; `count` is a number of its own, because one line can hold several branches. */
function missedIn(fileCoverage) {
  const { f, fnMap, b, branchMap } = fileCoverage.data;
  // A file that runs both as itself and from a build has each function and branch twice when their ends differ by a column, so code is one when it starts at one place.
  const functions = new Map();
  const branches = new Map();
  const add = (kind, key, line, hits) => {
    const ran = hits > 0 || kind.get(key)?.ran === true;
    kind.set(key, { line, ran });
  };
  for (const [id, { loc }] of Object.entries(fnMap)) {
    add(functions, placeOf(loc), loc.start.line, f[id]);
  }
  for (const [id, { type, loc, locations }] of Object.entries(branchMap)) {
    b[id].forEach((hits, arm) => {
      // An `if` with no `else` has a second branch with no place of its own.
      const line = locations[arm].start.line ?? loc.start.line;
      add(branches, [placeOf(loc), type, arm].join(), line, hits);
    });
  }
  const notRun = (kind) => {
    const missed = [...kind.values()].filter(({ ran }) => !ran);
    return { count: missed.length, at: unique(missed.map(({ line }) => line)) };
  };
  const lines = fileCoverage.getUncoveredLines().map(Number);
  return {
    lines: { count: lines.length, at: unique(lines) },
    functions: notRun(functions),
    branches: notRun(branches),
  };
}

function exceptionFaults(root, file, { reason, test }) {
  const faults = [];
  if (!REASONS.includes(reason)) {
    faults.push(`${file}: the reason of an exception is "${REASONS.join('" or "')}"`);
  }
  if (!test || !existsSync(join(root, test))) {
    faults.push(`${file}: an exception names the file of the test that covers it, not "${test}"`);
  }
  return faults;
}

/**
 * Vitest's own limits cannot hold the rule "unit tests run 100% of the code": they leave out a file Vitest cannot read, and they stay green when a file gets better than its exception. So this coverage reporter compares each counted file with its exact numbers (README.md).
 */
export default class FullCoverageReporter {
  constructor({ projectRoot, include, exclude, exceptions }) {
    this.root = projectRoot;
    this.files = countedFiles({ root: projectRoot, include, exclude });
    this.exceptions = exceptions;
  }

  execute(context) {
    const coverage = new Map();
    context.getTree("flat").visit({
      onDetail: (node) => {
        const fileCoverage = node.getFileCoverage();
        coverage.set(relative(this.root, fileCoverage.path), missedIn(fileCoverage));
      },
    });
    const faults = this.files.flatMap((file) => this.#faultsOf(file, coverage.get(file)));
    for (const [file, exception] of Object.entries(this.exceptions)) {
      if (this.files.includes(file)) faults.push(...exceptionFaults(this.root, file, exception));
      else faults.push(`${file}: is an exception, and no counted file has this path`);
    }
    if (faults.length === 0) return;
    console.error(`\nUnit tests run 100% of the code (checks/tests/README.md):\n`);
    for (const fault of faults) console.error(`- ${fault}`);
    process.exitCode = 1;
  }

  #faultsOf(file, missed) {
    if (!missed) return [`${file}: Vitest cannot read this file, so nothing in it is counted`];
    const faults = [];
    if (SKIP_COMMENT.test(readFileSync(join(this.root, file), "utf8"))) {
      faults.push(`${file}: has a comment that skips code; write the test or an exception`);
    }
    for (const kind of KINDS) {
      const allowed = this.exceptions[file]?.[kind] ?? 0;
      const { count, at } = missed[kind];
      if (count > allowed) {
        const limit = allowed ? `, and its exception allows ${allowed}` : "";
        faults.push(`${file}: no test runs ${amount(count, kind)}${limit} (line ${at.join(", ")})`);
      } else if (count < allowed) {
        faults.push(
          `${file}: no test runs ${amount(count, kind)}; lower its exception from ${allowed}`,
        );
      }
    }
    return faults;
  }
}
