import type { Does, Word } from "./command-line";

export const prompt = "$ ";

// The page draws a text at 14px beside a command at 15px, both monospace, so a character of a text is this much of a character of the command
const textCharacter = 14 / 15;
// Between a word's line and its text, in characters of the command; the styles leave the same
const textGap = 3;
// Spare room at each edge of the figure
const edgeRoom = 2;

const doesLength = (does: Does) =>
  does.reduce((sum, part) => sum + (typeof part === "string" ? part : part.code).length, 0);

/**
 * The figure of the command line: the command with a text on each side of it, and one line from
 * each explained word straight down to its text. Every measure counts characters of the command,
 * since each character of a monospace typeface is as wide as the next.
 */
export type Figure = {
  /** The room left of the prompt and right of the command, for the widest text of each side */
  leftRoom: number;
  rightRoom: number;
  width: number;
  /** Where the middle of each word is, from the left edge of the figure */
  middles: number[];
  /** The first word whose text is on the right; the texts of the explained words before it are on the left */
  half: number;
  /** A row holds the text of one word of each side, by the word's place in `words` */
  rows: { left: number; right?: number }[];
};

/**
 * `before` is the figure of the last command that starts processes. A command with no explained
 * word keeps its left room and at least its width, so that it stays where the visitor types.
 */
export function figureOf(words: Word[], commandLength: number, before?: Figure): Figure {
  const length = prompt.length + commandLength;
  const middleInCommand = ({ start, text }: Word) => prompt.length + start + text.length / 2;
  const textLength = ({ does }: Word) => (does ? doesLength(does) * textCharacter + textGap : 0);

  // The explained words of the first half take their texts on the left, the others on the right. A row holds one word of each half, the outer words first, so each line runs straight down between the two texts of every row it passes.
  const explained = words.flatMap(({ does }, index) => (does ? [index] : []));
  const half = explained[Math.ceil(explained.length / 2)] ?? words.length;
  const rows = explained
    .filter((index) => index < half)
    .map((left, row) => {
      const right = explained[explained.length - 1 - row];
      return { left, right: right !== undefined && right >= half ? right : undefined };
    });

  const room = (side: Word[], past: (word: Word) => number) =>
    edgeRoom + Math.ceil(Math.max(0, ...side.map(past)));
  const leftRoom =
    before?.leftRoom ??
    room(words.slice(0, half), (word) => textLength(word) - middleInCommand(word));
  const rightRoom = before
    ? Math.max(edgeRoom, before.width - leftRoom - length)
    : room(words.slice(half), (word) => middleInCommand(word) + textLength(word) - length);

  return {
    leftRoom,
    rightRoom,
    width: leftRoom + length + rightRoom,
    middles: words.map((word) => leftRoom + middleInCommand(word)),
    half,
    rows,
  };
}
