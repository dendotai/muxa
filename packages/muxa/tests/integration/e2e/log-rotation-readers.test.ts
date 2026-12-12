import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { muxaPath, muxaRuntime } from "@tests/helpers/constants";
import { deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { followLogs } from "@tests/helpers/follow-runner";
import {
  createProject,
  KB,
  LINE,
  MB,
  numbers,
  read,
  readIfExists,
  START_LINE,
  size,
  until,
} from "@tests/helpers/log-size-limits";
import { quit, runInTerminal } from "@tests/helpers/terminal-runner";
import { waitUntil } from "@tests/helpers/wait-until";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(deleteCreatedDirs);

// Each run starts dekit, and muxa checks the sizes once per second
vi.setConfig({ testTimeout: 30000 });

describe("muxa logs beside a rotation", () => {
  it("prints each line once to a reader that stops during two rotations", async () => {
    const { cwd, dir } = createProject({ maxSizePerProcess: "8MB" });
    const file = path.join(dir, "web.log");
    // Under half of the limit, and more than a pipe holds
    const COUNT = 40000;
    const run = runInTerminal(
      [
        "-c",
        `${numbers(1, COUNT)}; ${until("go")}; ${numbers(1, COUNT)}; ${until("again")}; ${numbers(1, COUNT * 2)}`,
        "web",
      ],
      { cwd },
    );
    await waitUntil(() => (size(file) ?? 0) >= COUNT * LINE + START_LINE, "web writes");
    const logs = spawn(muxaRuntime, [muxaPath, "logs", "web"], {
      cwd,
      stdio: ["ignore", "pipe", "inherit"],
    });
    const reader = logs.stdout[Symbol.asyncIterator]();
    const decoder = new TextDecoder();
    let text = decoder.decode((await reader.next()).value);
    for (const go of ["go", "again"]) {
      const first = readIfExists(`${file}.1`).slice(0, 200);
      fs.writeFileSync(path.join(cwd, go), "");
      await waitUntil(() => readIfExists(`${file}.1`).slice(0, 200) !== first, "web rotates");
      await waitUntil(() => (size(file) ?? Infinity) < 4 * MB, "web is empty");
    }
    for (let chunk = await reader.next(); !chunk.done; chunk = await reader.next()) {
      text += decoder.decode(chunk.value);
    }
    expect(await quit(run)).toBe(0);

    const lines = text.split("\n").slice(1, -1);
    expect(lines.length).toBe(COUNT);
    expect(lines.findIndex((line, i) => Number(line) !== i + 1)).toBe(-1);
  });
});

describe("muxa logs -f", () => {
  it("prints each line once across rotations", async () => {
    const { cwd, dir } = createProject({ maxSizePerProcess: "200KB" });
    const file = path.join(dir, "web.log");
    // Each part is over half of the limit, and the process writes nothing while a rotation empties the log file
    const PART = 1200;
    const PARTS = 4;
    const parts = Array.from({ length: PARTS }, (_, i) => {
      return `${until(`go${i}`)}; ${numbers(i * PART + 1, (i + 1) * PART)}`;
    });
    const muxa = runInTerminal(["-c", `${parts.join("; ")}; echo end`, "web"], { cwd });
    await waitUntil(() => size(file) !== undefined, "muxa starts the log");
    const run = followLogs(["web", "-f"], cwd);
    for (let i = 0; i < PARTS; i++) {
      fs.writeFileSync(path.join(cwd, `go${i}`), "");
      await run.waitFor(`${String((i + 1) * PART).padStart(99, "0")}\n`, 10000);
      await waitUntil(
        () => size(`${file}.1`) !== undefined && (size(file) ?? 0) < 100 * KB,
        "web rotates",
      );
    }
    await run.waitFor("end\n");
    expect(await quit(muxa)).toBe(0);
    expect(run.running()).toBe(true);
    await run.interrupt();

    const [startLine, ...lines] = run.output().split("\n");
    expect(startLine).toMatch(/^=== muxa started /);
    expect(lines).toEqual([
      ...Array.from({ length: PARTS * PART }, (_, i) => String(i + 1).padStart(99, "0")),
      "end",
      "",
    ]);
  });

  it("prints all that a fast writer leaves in the log files, once and in order", async () => {
    const { cwd, dir } = createProject({ maxSizePerProcess: "200KB" });
    const file = path.join(dir, "web.log");
    const muxa = runInTerminal(["-c", numbers(1, 100_000_000), "web"], { cwd });
    // A second name keeps a rotated file, and its inode from another one
    const kept: string[] = [];
    const inodes = new Set<number>();
    const keep = setInterval(() => {
      const inode = fs.statSync(`${file}.1`, { throwIfNoEntry: false })?.ino;
      if (inode === undefined || inodes.has(inode)) return;
      inodes.add(inode);
      kept.push(path.join(cwd, `kept-${kept.length}`));
      fs.linkSync(`${file}.1`, kept.at(-1) ?? "");
    }, 20);
    await waitUntil(() => kept.length > 0, "web rotates");
    const run = followLogs(["web", "-f"], cwd);
    await waitUntil(() => kept.length > 5, "web rotates");
    // Until muxa has printed the last rotated file
    await sleep(500);
    await run.interrupt();
    expect(await quit(muxa)).toBe(0);
    clearInterval(keep);

    // Not the first and the last line of a file: a rotation cuts a line where its copy ends, and
    // `muxa logs -f` prints the two parts as one line, or after a `\r` only the second part. It
    // can also print, from the log file, lines that the rotation then loses, which are in no file.
    const inFiles = [...kept, file].flatMap((name) =>
      read(name)
        .replaceAll("\r", "")
        .split("\n")
        .slice(1, -1)
        .filter((line) => /^\d{99}$/.test(line)),
    );
    const whole = new Set(inFiles);
    const output = run.output();
    expect(output.length).toBeGreaterThan(
      kept.slice(1).reduce((sum, name) => sum + (size(name) ?? 0), 0) * 0.9,
    );
    const printed = output.split("\n").filter((line) => whole.has(line));
    const expected = inFiles.slice(
      inFiles.indexOf(printed[0] ?? ""),
      inFiles.indexOf(printed.at(-1) ?? "") + 1,
    );
    expect(printed.length).toBe(expected.length);
    expect(printed.findIndex((line, i) => line !== expected[i])).toBe(-1);
  });
});
