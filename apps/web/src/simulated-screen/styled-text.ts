export type Span = { text: string; color?: string; ground?: string; bold?: boolean };

/** One line of text. A blank line has no span. */
export type Row = Span[];

// The colours the real muxa screen draws with; `product-page-screen.test.ts` in packages/muxa compares them with the real screen.
export const colors = {
  ground: "#161b22",
  text: "#d1d7e0",
  dim: "#9198a1",
  border: "#3d444d",
  focusedBorder: "#6caeff",
  title: "#9198a1",
  focusedTitle: "#f0f6fc",
  selectedRow: "#424a57",
  statusUp: "#56d364",
  statusDown: "#a3acb8",
  failed: "#ffa198",
  key: "#e3b341",
  link: "#6caeff",
  menuGround: "#212830",
  // Copy mode: the text and the ground of the selected cells, and the ground of the COPY badge, which has the text colour of a selected cell
  selectedText: "#484f58",
  selection: "#39c5cf",
  badge: "#e3b341",
} as const;

/** One character of the screen's grid, with every colour set. */
export type Cell = { char: string; color: string; ground: string; bold: boolean };

export function cellsOf(row: Row, ground: string): Cell[] {
  return row.flatMap((span) =>
    [...span.text].map((char) => ({
      char,
      color: span.color ?? colors.text,
      ground: span.ground ?? ground,
      bold: span.bold ?? false,
    })),
  );
}

/** Exactly `width` cells: the rest is cut, as the real screen cuts a line at its pane's edge, or filled with blanks. */
export function fit(cells: Cell[], width: number, ground: string): Cell[] {
  const blank: Cell = { char: " ", color: colors.text, ground, bold: false };
  return [
    ...cells.slice(0, width),
    ...Array.from({ length: Math.max(0, width - cells.length) }, () => blank),
  ];
}

/** The cells as a row, with one span for each stretch drawn in one style. */
export function rowOf(cells: Cell[]): Row {
  const row: Required<Span>[] = [];
  for (const { char, ...style } of cells) {
    const last = row.at(-1);
    if (
      last &&
      last.color === style.color &&
      last.ground === style.ground &&
      last.bold === style.bold
    ) {
      last.text += char;
    } else {
      row.push({ text: char, ...style });
    }
  }
  return row;
}

/**
 * A box as the real screen draws it: the title in the top border, one cell after the corner, and
 * the focused box in its own border and title colours. `lines` are cut or filled to the box.
 */
export function box(
  { title, focused, width }: { title: string; focused: boolean; width: number },
  lines: Cell[][],
  ground: string,
): Cell[][] {
  const border = focused ? colors.focusedBorder : colors.border;
  const drawn = (text: string) => cellsOf([{ text, color: border }], ground);
  const titleSpan: Span = focused
    ? { text: ` ${title} `, color: colors.focusedTitle, bold: true }
    : { text: ` ${title} `, color: colors.title };
  return [
    fit(
      [...drawn("┌"), ...cellsOf([titleSpan], ground), ...drawn("─".repeat(width))],
      width - 1,
      ground,
    ).concat(drawn("┐")),
    ...lines.map((line) => [...drawn("│"), ...fit(line, width - 2, ground), ...drawn("│")]),
    drawn(`└${"─".repeat(width - 2)}┘`),
  ];
}

/** The cells `from` up to `to` of a row, as a row. */
export function rowSlice(row: Row, from: number, to: number): Row {
  const slice: Row = [];
  let at = 0;
  for (const span of row) {
    const text = span.text.slice(Math.max(0, from - at), Math.max(0, to - at));
    if (text) slice.push({ ...span, text });
    at += span.text.length;
  }
  return slice;
}

/** A row as plain text, for a reader of the screen and for tests. */
export function rowText(row: Row): string {
  return row.map((span) => span.text).join("");
}

/** The row as the lines a pane `width` cells wide shows: a longer line goes on in the next row, as in a terminal. */
export function wrap(row: Row, width: number): Row[] {
  let line: Row = [];
  let used = 0;
  const lines = [line];
  for (const span of row) {
    let { text } = span;
    while (text.length > width - used) {
      line.push({ ...span, text: text.slice(0, width - used) });
      text = text.slice(width - used);
      line = [];
      used = 0;
      lines.push(line);
    }
    if (text) line.push({ ...span, text });
    used += text.length;
  }
  return lines;
}

/** A colour as the real screen draws it behind an open menu: each channel at 127/255, rounded down. */
export function dimmed(color: string): string {
  const channels = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  return `#${channels
    .map((channel) =>
      Math.floor((channel * 127) / 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}
