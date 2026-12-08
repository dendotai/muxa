import { expect, it } from "vitest";
import { testModeDekit } from "@/test-mode";

it("prints the console and the runner's stop, returns 0, then answers as a stopped runner", async () => {
  const lines: string[] = [];
  const dekit = testModeDekit({
    log: (line) => lines.push(line),
    error: (line) => lines.push(line),
  });

  expect(await dekit.attach(["-C", "/project/.muxa/runners/dev"])).toEqual({
    code: 0,
    signal: null,
  });

  expect(lines).toEqual([
    "Would execute: dekit '-C' '/project/.muxa/runners/dev'",
    "Would execute: dekit '-C' '/project/.muxa/runners/dev' 'runner' 'stop'",
  ]);
  expect(
    dekit.read(["-C", "/project/.muxa/runners/dev", "runner", "status", "--json"]).status,
  ).toBe(1);
});
