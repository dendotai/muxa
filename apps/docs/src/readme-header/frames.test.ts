import { describe, expect, test } from "vitest";
import type { Row } from "@/simulated-screen";
import { type HeaderFrame, type HeaderScript, headerFrames, PANE_ROWS } from "./frames";

const line = (text: string): Row => [{ text }];
const script: HeaderScript = {
  command: "muxa -s api dev -c 'docker compose up postgres' db",
  processes: [
    { tabName: "api:dev", lines: [line("> dev"), line("ready")] },
    { tabName: "db", lines: [line("LOG: starting"), line("LOG: ready")] },
  ],
  laterLines: ["GET /a", "GET /b", "GET /c", "GET /d", "GET /e", "GET /f"].map(line),
};
const { frames, loop } = headerFrames(script);

const typing = frames.filter((frame) => frame.typed !== null);
const screen = frames.filter((frame) => frame.typed === null);
const paneText = (frame: HeaderFrame) =>
  frame.pane.map((row) => row.map((span) => span.text).join(""));

describe("headerFrames", () => {
  test("the frames run in time order, inside one loop of about 8 seconds", () => {
    const times = frames.map((frame) => frame.at);
    expect(times[0]).toBe(0);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times.at(-1)).toBeLessThan(loop);
    expect(loop).toBeGreaterThan(6);
    expect(loop).toBeLessThan(10);
  });

  test("the cursor blinks once at the empty prompt, before the first key", () => {
    const empty = typing.filter((frame) => frame.typed === 0);
    expect(empty.map((frame) => frame.cursor)).toEqual([true, false, true]);
  });

  test("the command types one character per frame, then waits whole for Enter", () => {
    const typed = typing.map((frame) => frame.typed);
    const keys = typed.slice(typed.indexOf(1));
    expect(keys).toEqual(Array.from({ length: script.command.length }, (_, i) => i + 1));
    expect(typing.slice(typed.indexOf(1)).every((frame) => frame.cursor)).toBe(true);
  });

  test("the keys come at uneven gaps, with a longer pause before each flag", () => {
    const keyFrames = typing.filter((frame) => frame.typed !== null && frame.typed > 0);
    const gaps = keyFrames.slice(1).map((frame, i) => frame.at - (keyFrames[i] as HeaderFrame).at);
    expect(new Set(gaps.map((gap) => gap.toFixed(3))).size).toBeGreaterThan(5);
    const flagStarts = [...script.command.matchAll(/ -/g)].map((match) => (match.index ?? 0) + 1);
    const gapBefore = (column: number) => gaps[column - 1];
    const plainGaps = gaps.filter((_, i) => !flagStarts.includes(i + 1));
    for (const column of flagStarts)
      expect(gapBefore(column)).toBeGreaterThan(Math.max(...plainGaps));
  });

  test("each process shows in order and is selected as it starts, and its lines print one by one", () => {
    for (const [i, process] of script.processes.entries()) {
      const first = screen.findIndex((frame) => frame.processes === i + 1);
      expect(screen[first]?.selected).toBe(i);
      const end = screen.findIndex((frame, k) => k > first && frame.selected !== i);
      const own = screen.slice(first, end === -1 ? undefined : end);
      expect(own.every((frame) => frame.processes === i + 1)).toBe(true);
      expect(own.map(paneText).at(-1)).toEqual(process.lines.map((row) => row[0]?.text));
      expect(own.map((frame) => frame.pane.length)).toEqual(
        Array.from({ length: process.lines.length + 1 }, (_, n) => n),
      );
    }
  });

  test("after the last process starts, the first is selected again and its later lines scroll its pane", () => {
    const back = screen.filter(
      (frame) => frame.processes === script.processes.length && frame.selected === 0,
    );
    expect(back.length).toBeGreaterThan(script.laterLines.length);
    const all = [...(script.processes[0]?.lines ?? []), ...script.laterLines].map(
      (row) => row[0]?.text,
    );
    expect(paneText(back.at(-1) as HeaderFrame)).toEqual(all.slice(-PANE_ROWS));
    expect(back.every((frame) => frame.pane.length <= PANE_ROWS)).toBe(true);
  });
});
