export type CodeFrameLine = {
  number: number;
  text: string;
  /** How many characters stand before the caret under this line; set on the line of an error with a column */
  caretAt?: number;
};

/**
 * The line of a text that an error names, with the lines around it, as a compiler prints them.
 * `line` and `column` count from 1, and a column past the end of its line points at the end.
 * With no column there is no caret.
 */
export function codeFrame(
  source: string,
  line: number,
  column?: number,
  context = 2,
): CodeFrameLine[] {
  const lines = source.split("\n");
  if (line < 1 || line > lines.length) return [];
  const first = Math.max(1, line - context);
  return lines.slice(first - 1, line + context).map((text, index) => {
    const number = first + index;
    if (number !== line || column === undefined) return { number, text };
    return { number, text, caretAt: Math.min(Math.max(column - 1, 0), text.length) };
  });
}

/** How many characters of a text stand before a place in it. `line` and `column` count from 1. */
export function offsetAt(source: string, line: number, column = 1): number {
  const lines = source.split("\n");
  const before = lines.slice(0, line - 1).reduce((count, text) => count + text.length + 1, 0);
  const inLine = Math.min(Math.max(column - 1, 0), lines[line - 1]?.length ?? 0);
  return Math.min(before + inLine, source.length);
}

/** The line and the column of a place in a text, both from 1, by the characters before it. */
export function placeAt(source: string, offset: number): { line: number; column: number } {
  const before = source.slice(0, offset).split("\n");
  return { line: before.length, column: (before.at(-1)?.length ?? 0) + 1 };
}
