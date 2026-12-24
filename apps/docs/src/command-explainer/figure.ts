// The layout of the explained command on the muxa product page, copied so the docs draw it alike

import type { ExplainedWord } from "./explain";

export const prompt = "$ ";

// Between a group's outer line and its texts, in characters of the command; the styles leave 1 of them between a line's end and its text
const textGap = 3;
const edgeRoom = 1;

export const shownText = ({ meaning }: ExplainedWord) => `${meaning}.`;

/** The text of an explained word, in its row, on one side of the command */
export type PlacedText = {
  /** The word's place in `words` */
  index: number;
  row: number;
  side: "left" | "right";
  /** The edge the texts of the word's group line up at, from the left edge of the figure: their right edge on the left side, their left edge on the right side */
  edge: number;
};

/**
 * The figure of the command line: the command, and under it the text of each explained word, with
 * one line from the word straight down to its row and then along it to its text. The texts of a
 * group (one process, or one option such as `-k`) stand in a column of their own, lined up at one
 * edge, the groups of the first part of the command on the left and the others on the right. Every
 * measure counts characters of the command, since each character of a monospace typeface is as
 * wide as the next.
 */
export type Figure = {
  /** The room left of the prompt and right of the command, for the widest text of each side */
  leftRoom: number;
  rightRoom: number;
  width: number;
  /** Where the middle of each word is, from the left edge of the figure */
  middles: number[];
  texts: PlacedText[];
  rowCount: number;
};

/**
 * The explained words, by group in the command's order. Unlike the product page, which leaves out a
 * group that repeats an earlier one's kinds of words, the docs explain every word.
 */
export function shownGroups(words: ExplainedWord[]): number[][] {
  const groups: number[][] = [];
  for (const [index, { meaning, group }] of words.entries()) {
    if (!meaning || group === undefined) continue;
    const last = groups.at(-1);
    if (last && words[last[0] as number]?.group === group) last.push(index);
    else groups.push([index]);
  }
  return groups;
}

/** `narrow`, when there is one, is the narrowest figure, for a page too narrow for the first one */
export function figureOf(
  words: ExplainedWord[],
  commandLength: number,
): Figure & { narrow?: Figure } {
  const length = prompt.length + commandLength;
  const middleInCommand = ({ start, typed }: ExplainedWord) =>
    prompt.length + start + typed.length / 2;
  const groups = shownGroups(words);

  // The groups before `split` take the left side, the others the right one. A side stacks its groups from the outer one down, with an empty row between two groups, and a group its words from the outer one, so each line runs down past the texts of the rows above it and never through one.
  const layout = (split: number) => {
    const texts: PlacedText[] = [];
    let leftNeed = 0;
    let rightNeed = 0;
    let leftRows = 0;
    for (const group of groups.slice(0, split)) {
      if (leftRows > 0) leftRows++;
      const edge =
        Math.min(...group.map((index) => middleInCommand(words[index] as ExplainedWord))) - textGap;
      for (const index of group) {
        texts.push({ index, row: leftRows++, side: "left", edge });
        leftNeed = Math.max(leftNeed, textLengthOf(words[index] as ExplainedWord) - edge);
      }
    }
    let rightRows = 0;
    for (const group of groups.slice(split).reverse()) {
      if (rightRows > 0) rightRows++;
      const edge =
        Math.max(...group.map((index) => middleInCommand(words[index] as ExplainedWord))) + textGap;
      for (const index of [...group].reverse()) {
        texts.push({ index, row: rightRows++, side: "right", edge });
        rightNeed = Math.max(
          rightNeed,
          edge + textLengthOf(words[index] as ExplainedWord) - length,
        );
      }
    }
    const leftRoom = edgeRoom + Math.ceil(leftNeed);
    const rightRoom = edgeRoom + Math.ceil(rightNeed);
    return {
      texts,
      rowCount: Math.max(leftRows, rightRows),
      leftRoom,
      rightRoom,
      width: leftRoom + length + rightRoom,
    };
  };
  type Layout = ReturnType<typeof layout>;
  const layouts = Array.from({ length: groups.length + 1 }, (_, split) => layout(split));
  // The first figure has the fewest rows, then the narrowest; the narrow one is the narrowest, then the fewest rows
  const best = layouts.reduce((a, b) =>
    b.rowCount < a.rowCount || (b.rowCount === a.rowCount && b.width < a.width) ? b : a,
  );
  const narrowest = layouts.reduce((a, b) =>
    b.width < a.width || (b.width === a.width && b.rowCount < a.rowCount) ? b : a,
  );

  const finish = ({ leftRoom, rightRoom, width, texts, rowCount }: Layout): Figure => ({
    leftRoom,
    rightRoom,
    width,
    middles: words.map((word) => leftRoom + middleInCommand(word)),
    texts: texts.map((text) => ({ ...text, edge: leftRoom + text.edge })),
    rowCount,
  });
  const figure = finish(best);
  if (narrowest === best || narrowest.width >= best.width) return figure;
  return { ...figure, narrow: finish(narrowest) };
}

const textLengthOf = (word: ExplainedWord) => shownText(word).length;
