import { describe, expect, it } from "vitest";
import { codeFrame, offsetAt } from "./code-frame";

const source = ["one", "two", "three", "four", "five", "six"].join("\n");

describe("the lines of a text around an error", () => {
  it("are two above and two below, with the caret's place on the line of the error", () => {
    expect(codeFrame(source, 4, 3)).toEqual([
      { number: 2, text: "two" },
      { number: 3, text: "three" },
      { number: 4, text: "four", caretAt: 2 },
      { number: 5, text: "five" },
      { number: 6, text: "six" },
    ]);
  });

  it("stop at the first and the last line of the text", () => {
    expect(codeFrame(source, 1, 1).map(({ number }) => number)).toEqual([1, 2, 3]);
    expect(codeFrame(source, 6, 1).map(({ number }) => number)).toEqual([4, 5, 6]);
  });

  it("point at the end of a line for a column past it", () => {
    expect(codeFrame(source, 2, 9)[1]).toEqual({ number: 2, text: "two", caretAt: 3 });
  });

  it("have no caret for an error with no column", () => {
    expect(codeFrame(source, 2)[1]).toEqual({ number: 2, text: "two" });
  });

  it("are none for a line the text lacks", () => {
    expect(codeFrame(source, 7, 1)).toEqual([]);
  });
});

describe("the place of a line and column in a text", () => {
  it("counts the characters before it", () => {
    expect(offsetAt(source, 1, 1)).toBe(0);
    expect(offsetAt(source, 3, 2)).toBe(9);
    expect(offsetAt(source, 2)).toBe(4);
  });

  it("stays in its line and in the text", () => {
    expect(offsetAt(source, 1, 40)).toBe(3);
    expect(offsetAt(source, 40, 1)).toBe(source.length);
  });
});
