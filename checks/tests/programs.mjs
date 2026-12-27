import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, linkSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Writes a program that a test starts, such as a fake `gh`, or replaces the one at `path`. macOS checks each new program file at its first start, which takes over 100 ms, so the run keeps one file per text, and each `path` is a hard link to it. */
export function writeProgram(path, text) {
  const programs = join(tmpdir(), "programs");
  const kept = join(programs, createHash("sha256").update(text).digest("hex"));
  if (!existsSync(kept)) {
    mkdirSync(programs, { recursive: true });
    // Under its final name only when it is whole, because the test files beside this one use it too.
    const whole = `${kept}-${randomUUID()}`;
    // Read-only, because a write through one link would change the program of every other test.
    writeFileSync(whole, text, { mode: 0o555 });
    renameSync(whole, kept);
  }
  rmSync(path, { force: true });
  linkSync(kept, path);
}

/** Runs a program as `spawnSync` does with `encoding: "utf8"`, and lets other tests of the file go on meanwhile (`describe.concurrent`). */
export function runProgram(program, args, { input = "", ...options }) {
  const { promise, resolve } = Promise.withResolvers();
  const child = spawn(program, args, options);
  const output = { stdout: "", stderr: "" };
  for (const name of ["stdout", "stderr"]) {
    child[name].setEncoding("utf8").on("data", (text) => {
      output[name] += text;
    });
  }
  child.on("close", (status) => resolve({ status, ...output }));
  child.stdin.end(input);
  return promise;
}
