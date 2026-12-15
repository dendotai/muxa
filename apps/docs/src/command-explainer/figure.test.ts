import { describe, expect, test } from "vitest";
import { explain } from "./explain";
import { figureOf } from "./figure";

/** The words the figure explains: none for a command muxa rejects */
const explainedWords = (command: string) => {
  const result = explain(command);
  return result.kind === "error" ? [] : result.words;
};

/** Each placed text as `word:side row`, the side as `l` or `r` */
const placed = (command: string) => {
  const words = explainedWords(command);
  const figure = figureOf(words, command.length);
  return figure.texts.map(({ index, side, row }) => `${words[index]?.typed}:${side[0]}${row}`);
};

describe("the figure of a command", () => {
  test("puts the texts of each process in a column of its own, and explains a process that repeats an earlier one's kinds of words too", () => {
    expect(placed('muxa -s api dev -s web dev -c "docker compose up postgres" db')).toEqual([
      "-s:l0",
      "api:l1",
      "dev:l2",
      "db:r0",
      '"docker compose up postgres":r1',
      "-c:r2",
      "dev:r4",
      "web:r5",
      "-s:r6",
    ]);
  });

  test("explains no word of a command muxa rejects", () => {
    expect(placed("muxa -s api")).toEqual([]);
  });

  test("has a narrower figure for a page too narrow for the first one", () => {
    const command = "muxa -d postgres db --ready tcp:5432 -s backend dev api --dep db";
    const figure = figureOf(explainedWords(command), command.length);
    expect(figure.narrow?.width).toBeLessThan(figure.width);
  });
});
