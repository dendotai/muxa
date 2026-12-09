import { describe, expect, it } from "vitest";
import { firstCommandLine, readCommandLine } from "./command-line";
import { figureOf } from "./figure";

const figure = (text: string) => figureOf(readCommandLine(text).words, text.length);

describe("the figure of the command line", () => {
  it("puts the texts of the first five explained words on the left and of the other four on the right, the outer words in the top row", () => {
    const { half, rows } = figure(firstCommandLine);
    expect(half).toBe(6);
    expect(rows).toEqual([
      { left: 1, right: 9 },
      { left: 2, right: 8 },
      { left: 3, right: 7 },
      { left: 4, right: 6 },
      { left: 5, right: undefined },
    ]);
  });

  it("is as wide as the command with the widest text of each side, and counts each word's middle in characters", () => {
    const { leftRoom, rightRoom, width, middles } = figure(firstCommandLine);
    expect({ leftRoom, rightRoom, width }).toEqual({ leftRoom: 24, rightRoom: 17, width: 104 });
    expect(middles.slice(0, 3)).toEqual([28, 32, 35.5]);
    expect(middles.at(-1)).toBe(86);
  });

  it("follows the texts when the command changes", () => {
    expect(figure("muxa -c htop")).toMatchObject({ leftRoom: 13, rightRoom: 42, width: 69 });
    expect(figure("muxa   -c htop").middles).toEqual([15, 21, 25]);
  });

  it("keeps the left room and the width of the figure before it for a command with no explained word, and grows with a longer one", () => {
    const before = figure(firstCommandLine);
    const short = "muxa -x";
    expect(figureOf(readCommandLine(short).words, short.length, before)).toMatchObject({
      leftRoom: 24,
      rightRoom: 71,
      width: 104,
      rows: [],
    });
    const long = `muxa ${"-x ".repeat(30)}`;
    expect(figureOf(readCommandLine(long).words, long.length, before)).toMatchObject({
      leftRoom: 24,
      rightRoom: 2,
      width: 123,
    });
  });
});
