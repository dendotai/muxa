import * as fs from "node:fs";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import {
  createProject,
  KB,
  LINE,
  numbers,
  read,
  readIfExists,
  START_LINE,
  size,
  until,
} from "@tests/helpers/log-size-limits";
import { runMuxa } from "@tests/helpers/muxa-runner";
import { quit, runInTerminal } from "@tests/helpers/terminal-runner";
import { waitUntil } from "@tests/helpers/wait-until";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(deleteCreatedDirs);

// Each run starts dekit, and muxa checks the sizes once per second
vi.setConfig({ testTimeout: 30000 });

describe("rotation of a log file", () => {
  it("moves the output to .log.1 at half of maxSizePerProcess, and muxa logs joins both", async () => {
    const { cwd, dir } = createProject({ maxSizePerProcess: "200KB" });
    const file = path.join(dir, "web.log");
    const run = runInTerminal(
      [
        "-c",
        `${numbers(1, 1000)}; ${until("more")}; ${numbers(1001, 1050)}; ${until("after")}; echo after`,
        "web",
        "-c",
        numbers(1, 900),
        "api",
      ],
      { cwd },
    );
    await waitUntil(() => (size(file) ?? 0) >= 1000 * LINE + START_LINE, "web writes");
    // Two checks of the sizes
    await sleep(2100);
    expect(size(`${file}.1`)).toBeUndefined();
    fs.writeFileSync(path.join(cwd, "more"), "");
    // A check can come while dekit still writes the 50 lines, and the rest then go to the new web.log
    await waitUntil(() => size(`${file}.1`) !== undefined, "web rotates");
    fs.writeFileSync(path.join(cwd, "after"), "");
    await waitUntil(() => readIfExists(file).endsWith("after\r\n"), "web writes on");
    expect(await quit(run)).toBe(0);

    expect(size(`${file}.1`)).toBeGreaterThanOrEqual(100 * KB);
    expect(fs.readdirSync(dir).sort()).toEqual([
      "api.log",
      "processes.json",
      "web.log",
      "web.log.1",
    ]);

    const { stdout } = await runMuxa(["logs", "web"], { cwd });
    const [startLine, ...lines] = stdout.split("\n");
    expect(startLine).toMatch(/^=== muxa started /);
    expect(lines).toEqual([
      ...Array.from({ length: 1050 }, (_, i) => String(i + 1).padStart(99, "0")),
      "after",
      "",
    ]);
  });

  it("loses few lines of a fast writer", async () => {
    const { cwd, dir } = createProject({ maxSizePerProcess: "2MB" });
    const file = path.join(dir, "web.log");
    const run = runInTerminal(["-c", numbers(1, 100_000_000), "web"], { cwd });
    // Each rotation brings another first line; a new file can get the inode of the old one
    const older = () => readIfExists(`${file}.1`).slice(0, 200);

    const ROTATIONS = 5;
    const lost: number[] = [];
    let last = 0;
    for (let seen = ""; lost.length < ROTATIONS; seen = older()) {
      await waitUntil(() => older() !== seen, "web rotates");
      await waitUntil(() => (size(file) ?? Infinity) < 500 * KB, "web is empty", 1000);
      await waitUntil(() => (size(file) ?? 0) > 10 * KB, "web writes on");
      // The last line before the rotation and the first one after it can be one line, cut in two
      const text = readIfExists(`${file}.1`).slice(-10 * KB) + read(file).slice(0, 10 * KB);
      const lines = (text.match(/^\d{99}(?=\r$)/gm) ?? []).map(Number);
      const gaps = lines.slice(1).map((line, i) => line - (lines[i] ?? 0) - 1);
      lost.push(gaps.reduce((sum, gap) => sum + gap, 0));
      last = lines.at(-1) ?? 0;
    }
    expect(await quit(run)).toBe(0);

    console.log(`Lines lost in ${ROTATIONS} rotations, of ${last} lines: ${lost.join(", ")}`);
    expect(Math.min(...lost)).toBeGreaterThanOrEqual(0);
    expect(lost.reduce((sum, count) => sum + count, 0)).toBeLessThan(last / 100);
  });
});
