import { describe, expect, it } from "vitest";
import {
  act,
  frame,
  initialScreen,
  keyAction,
  type ScreenAction,
  type ScreenState,
  selectedText,
} from "./screen";
import { colors, rowText } from "./styled-text";

function press(state: ScreenState, ...keys: string[]): ScreenState {
  return keys.reduce((current, key) => {
    const action = keyAction(current, key);
    if (!action) throw new Error(`The screen takes no key "${key}"`);
    return act(current, action);
  }, state);
}

function ctrlA(state: ScreenState): ScreenState {
  const action = keyAction(state, "a", true);
  if (!action) throw new Error("The screen takes no Ctrl+A");
  return act(state, action);
}

const acted = (state: ScreenState, ...actions: ScreenAction[]) => actions.reduce(act, state);
const focused = act(initialScreen, { type: "focus" });
const text = (state: ScreenState) => frame(state).rows.map(rowText);
const helpLine = (state: ScreenState) => text(state).at(-2)?.slice(1, -1).trimEnd();

/** The box whose title is drawn as the focused one's */
function focusedBox(state: ScreenState): string | undefined {
  return frame(state)
    .rows[0]?.find((span) => span.bold)
    ?.text.trim();
}

type Styled = { char: string; color?: string; ground?: string };
/** The cells of the output pane, row by row */
function paneCells(state: ScreenState): Styled[][] {
  const { rows, outputPane } = frame(state);
  if (!outputPane) return [];
  return rows
    .slice(outputPane.top, outputPane.bottom)
    .map((row) =>
      row
        .flatMap(({ text: spanText, color, ground }) =>
          [...spanText].map((char) => ({ char, color, ground })),
        )
        .slice(outputPane.left, outputPane.right),
    );
}

/** The selected cells of each row of the output pane, as text; the cursor's cell is one of them */
const selected = (state: ScreenState) =>
  paneCells(state).map((row) =>
    row
      .filter(({ ground }) => ground === colors.selection || ground === colors.text)
      .map(({ char }) => char)
      .join(""),
  );

/** The place of the cursor in the output pane, drawn as a block */
function cursor(state: ScreenState): { row: number; column: number } | undefined {
  const cells = paneCells(state);
  const row = cells.findIndex((line) => line.some(({ ground }) => ground === colors.text));
  if (row < 0) return undefined;
  return { row, column: cells[row]?.findIndex(({ ground }) => ground === colors.text) ?? -1 };
}

// The output pane of the first frame: 11 rows of 88 cells, from row 1 and column 31 of the grid
const lastLine = "GET /api/cart 200";
const lineBefore = "GET /api/products 200";
const down = (row: number, column: number): ScreenAction => ({ type: "mouse-down", row, column });
const drag = (row: number, column: number): ScreenAction => ({ type: "mouse-drag", row, column });

describe("the pane with the keys", () => {
  const inOutput = press(ctrlA(focused), "Tab");

  it("is the process list at the start, and the output after Ctrl+A and then Tab, and the list again after the same", () => {
    expect(focusedBox(focused)).toBe("Tasks");
    expect(focusedBox(inOutput)).toBe("Terminal");
    expect(focusedBox(press(ctrlA(inOutput), "Tab"))).toBe("Tasks");
  });

  it("draws only the box of that pane as the focused one, and neither without the focus of the page", () => {
    // The top left corner of each box
    const borders = (state: ScreenState) => {
      const colorsOfRow = (frame(state).rows[0] ?? []).flatMap(({ text: spanText, color }) =>
        [...spanText].map(() => color),
      );
      return [colorsOfRow[0], colorsOfRow[30]];
    };
    expect(borders(focused)).toEqual([colors.focusedBorder, colors.border]);
    expect(borders(inOutput)).toEqual([colors.border, colors.focusedBorder]);
    expect(borders(act(inOutput, { type: "blur" }))).toEqual([colors.border, colors.border]);
    expect(focusedBox(act(inOutput, { type: "blur" }))).toBeUndefined();
  });

  it("names in the help line the keys that work in the output", () => {
    expect(helpLine(inOutput)).toBe(" <C-a Tab: Toggle focus>  <C-a: ...>");
  });

  it("leaves every key but Ctrl+A to the browser in the output, since the real muxa sends them to the process", () => {
    for (const key of ["j", "k", "s", "x", "r", "q", "z", "v", "PageUp", "Tab", "Escape"]) {
      expect(keyAction(inOutput, key), key).toBeUndefined();
    }
    expect(keyAction(inOutput, "a", true)).toEqual({ type: "prefix" });
  });

  it("shows the cursor of the process in the output, on the row of its next line", () => {
    expect(cursor(focused)).toBeUndefined();
    expect(cursor(inOutput)).toEqual({ row: 10, column: 0 });
    expect(cursor(act(inOutput, { type: "blur" }))).toBeUndefined();
    expect(cursor(act(inOutput, { type: "scroll", rows: 1 }))).toBeUndefined();
  });

  it("scrolls the output with the wheel in either pane", () => {
    const scrolled = act(inOutput, { type: "scroll", rows: 2 });
    expect(text(scrolled)[1]).toContain("> tsx watch src/server.ts");
    expect(focusedBox(scrolled)).toBe("Terminal");
  });

  it("is the output after a press of the mouse on it, and the list after a press on the list", () => {
    const pressed = act(focused, down(5, 40));
    expect(focusedBox(pressed)).toBe("Terminal");
    expect(focusedBox(act(pressed, down(5, 10)))).toBe("Tasks");
    // The border of the list's box is the list
    expect(focusedBox(act(pressed, down(0, 10)))).toBe("Tasks");
  });

  it("stays where it is after a press on the border of the output's box or on the help line", () => {
    expect(act(focused, down(0, 40))).toBe(focused);
    expect(act(focused, down(5, 30))).toBe(focused);
    expect(act(inOutput, down(14, 5))).toBe(inOutput);
  });

  it("is the process list again after zoom, and at a new start of muxa", () => {
    const zoomed = press(ctrlA(inOutput), "z");
    expect(zoomed.zoomed).toBe(true);
    expect(focusedBox(press(ctrlA(zoomed), "Tab"))).toBe("Tasks");
    expect(focusedBox(press(ctrlA(inOutput), "q", "x", "Enter"))).toBe("Tasks");
  });
});

describe("the keys after Ctrl+A", () => {
  const wide = act(focused, { type: "resize", columns: 160, rows: 16 });

  it("are named in the help line until the next key", () => {
    expect(helpLine(ctrlA(wide))).toBe(
      " <Tab: Toggle focus>  <j: Next>  <k: Prev>  <h: Focus task list>  <l: Focus terminal>  <z: Zoom>  <[: Enter copy mode>  <d: Detach>  <q: Quit>",
    );
    expect(helpLine(press(ctrlA(wide), "j"))).toBe(helpLine(wide));
  });

  it("each do what the help line says", () => {
    const after = (key: string) => press(ctrlA(focused), key);
    expect(after("j").selected).toBe(1);
    expect(after("k").selected).toBe(2);
    expect(focusedBox(after("l"))).toBe("Terminal");
    expect(focusedBox(press(ctrlA(after("l")), "h"))).toBe("Tasks");
    expect(after("z").zoomed).toBe(true);
    expect(text(after("[")).join("\n")).toContain(" COPY ");
    expect(after("d").closed).toEqual({ leftRunning: ["api:dev", "web:dev", "db"] });
    expect(after("q").quitMenuEntry).toBe(0);
    for (const key of ["j", "k", "l", "z", "[", "d", "q"]) expect(after(key).prefixed).toBe(false);
  });

  it("work in the output and in zoom too, where a selected process keeps its pane", () => {
    const inOutput = press(ctrlA(focused), "l");
    expect(focusedBox(press(ctrlA(inOutput), "j"))).toBe("Terminal");
    const zoomed = press(focused, "z");
    expect(press(ctrlA(zoomed), "j")).toMatchObject({ zoomed: true, selected: 1 });
    expect(focusedBox(press(ctrlA(zoomed), "l"))).toBe("Terminal");
    expect(press(ctrlA(zoomed), "l").zoomed).toBe(false);
  });

  it("are forgotten after any other key, a second Ctrl+A, or the loss of the focus", () => {
    expect(press(ctrlA(focused), "b")).toEqual(focused);
    expect(ctrlA(ctrlA(focused))).toEqual(focused);
    expect(act(ctrlA(focused), { type: "blur" }).prefixed).toBe(false);
  });

  it("wait while a modifier key goes down on the way to the next key", () => {
    expect(keyAction(ctrlA(focused), "Shift")).toBeUndefined();
    expect(keyAction(ctrlA(focused), "Control", true)).toBeUndefined();
  });
});

describe("copy mode", () => {
  const copying = press(focused, "v");

  it("starts with v in the process list, gives the output the keys, and shows the badge at the top right of the pane", () => {
    expect(focusedBox(copying)).toBe("Terminal");
    const badge = paneCells(copying)[0]?.slice(-6) ?? [];
    expect(badge.map(({ char }) => char).join("")).toBe(" COPY ");
    expect(badge.every((cell) => cell.ground === "#e3b341" && cell.color === "#484f58")).toBe(true);
    expect(
      paneCells(focused)[0]
        ?.slice(-6)
        .some(({ char }) => char !== " "),
    ).toBe(false);
  });

  it("names its keys in the help line", () => {
    expect(helpLine(copying)).toBe(
      " <v: Select end position>  <c: Copy selected text>  <Esc: Leave copy mode>  <C-a: ...>",
    );
  });

  it("starts with the cursor on the bottom row of the pane, on a cell in the colours of a selected one", () => {
    expect(cursor(copying)).toEqual({ row: 10, column: 0 });
    const [cell] = paneCells(act(copying, { type: "blur" }))[10] ?? [];
    expect(cell).toEqual({ char: " ", color: "#484f58", ground: "#39c5cf" });
  });

  it("moves the cursor with h, j, k, l and the arrows, up to the sides of the pane and its bottom row", () => {
    expect(cursor(press(copying, "k", "l", "l"))).toEqual({ row: 9, column: 2 });
    expect(cursor(press(copying, "ArrowUp", "ArrowRight", "ArrowLeft", "ArrowDown"))).toEqual({
      row: 10,
      column: 0,
    });
    expect(press(copying, "h")).toBe(copying);
    expect(press(copying, "j")).toBe(copying);
    const right = press(copying, ...Array<string>(100).fill("l"));
    expect(cursor(right)).toEqual({ row: 10, column: 87 });
  });

  it("moves the cursor above the pane, up to the first row of the output, and does not scroll with it", () => {
    const up = press(copying, ...Array<string>(14).fill("k"));
    expect(cursor(up)).toBeUndefined();
    expect(press(up, "k")).toBe(up);
    expect(text(up)[1]).toBe(text(copying)[1]);
    // The output has four rows above the pane
    expect(cursor(press(up, "PageUp"))).toEqual({ row: 0, column: 0 });
  });

  it("selects from the cell where v was pressed to the cursor, with whole rows between the two", () => {
    const one = press(copying, "k", "v");
    expect(selected(one).slice(8)).toEqual(["", "G", ""]);
    const more = press(one, "k", "l", "l");
    expect(selected(more).slice(8)).toEqual([`T /api/products 200${" ".repeat(67)}`, "G", ""]);
    expect(selectedText(more)).toBe("T /api/products 200\nG");
    // A second v changes nothing
    expect(press(more, "v")).toBe(more);
  });

  it("selects towards the end of the output too", () => {
    const state = press(copying, "k", "k", "l", "l", "l", "l", "v", "j", "h");
    expect(selectedText(state)).toBe(`${lineBefore.slice(4)}\n${lastLine.slice(0, 4)}`);
  });

  it("copies a selection that goes on below the last line of the output, where the rows are empty", () => {
    const tall = act(focused, { type: "resize", columns: 120, rows: 60 });
    const selecting = press(ctrlA(tall), "[", "k", "k", "v", "j");
    expect(selectedText(selecting)).toBe("\n");
  });

  it("has no text to copy before a selection is started, and leaves copy mode at a copy all the same", () => {
    expect(selectedText(focused)).toBeUndefined();
    expect(selectedText(copying)).toBeUndefined();
    const left = press(copying, "c");
    expect(text(left).join("\n")).not.toContain("COPY");
    expect(focusedBox(left)).toBe("Terminal");
    expect(selected(left).join("")).toBe(" ");
  });

  it("leaves copy mode at a copy of a selection and with Escape, and the output keeps the keys", () => {
    const selecting = press(copying, "k", "v", "l");
    expect(selectedText(selecting)).toBe("GE");
    for (const key of ["c", "Escape"]) {
      const left = press(selecting, key);
      expect(selectedText(left)).toBeUndefined();
      expect(helpLine(left)).toBe(" <C-a Tab: Toggle focus>  <C-a: ...>");
    }
  });

  it("leaves a key that is none of its own to the browser", () => {
    for (const key of ["q", "s", "x", "r", "z", "y", "Enter", " ", "Tab"]) {
      expect(keyAction(copying, key), key).toBeUndefined();
    }
  });

  it("scrolls with Page Up, Page Down and the wheel, counts the rows in its badge, and keeps the selection on its cells", () => {
    const selecting = press(copying, "k", "v");
    const up = act(selecting, { type: "scroll", rows: 3 });
    expect(text(up)[1]?.slice(31, 119)).toMatch(/^> dev {75}COPY -3 $/);
    expect(selected(up)).toEqual(Array(11).fill(""));
    expect(text(press(selecting, "PageUp"))[1]).toContain(" COPY -4 ");
    expect(press(up, "PageDown")).toEqual(selecting);
  });

  it("copies only the rows of the selection that the pane shows, each up to the end of its text", () => {
    const all = press(copying, "k", "v", ...Array<string>(13).fill("k"));
    expect(selectedText(all)?.split("\n")).toEqual([
      "ready  api listening on http://localhost:3000",
      "db     connected to postgres://localhost:5432/shop",
      "GET /api/products 200",
      "GET /api/cart 200",
      "GET /api/products/notebook 200",
      "GET /api/cart 200",
      "POST /api/cart 201",
      "DELETE /api/cart/notebook 204",
      lineBefore,
      "G",
    ]);
    // After four rows up, the pane shows the first rows of the output and not its last three
    expect(selectedText(press(all, "PageUp"))?.split("\n")).toEqual([
      "",
      "> dev",
      "> tsx watch src/server.ts",
      "",
      "ready  api listening on http://localhost:3000",
      "db     connected to postgres://localhost:5432/shop",
      "GET /api/products 200",
      "GET /api/cart 200",
      "GET /api/products/notebook 200",
      "GET /api/cart 200",
      "POST /api/cart 201",
      "",
    ]);
  });

  it("goes to the end of the output with End, and takes the cursor to the bottom row", () => {
    const up = press(copying, "k", "k", "l", "PageUp");
    const end = press(up, "End");
    expect(text(end)[1]).toBe(text(copying)[1]);
    expect(cursor(end)).toEqual({ row: 10, column: 1 });
    expect(press(end, "End")).toBe(end);
  });

  it("copies a line that goes on in the next row with no line break there", () => {
    const narrow = act(focused, { type: "resize", columns: 50, rows: 30 });
    const { outputPane } = frame(narrow);
    const rows = text(narrow);
    const first = rows.findIndex((row) => row.includes("ready  api listening"));
    expect(rows[first + 1]).toContain("3000");
    const state = acted(
      narrow,
      down(first, outputPane?.left ?? 0),
      drag(first + 1, (outputPane?.right ?? 0) - 1),
    );
    expect(selectedText(state)).toBe("ready  api listening on http://localhost:3000");
  });

  it("stays with its process while another is selected", () => {
    const other = press(ctrlA(copying), "j");
    expect(text(other).join("\n")).not.toContain("COPY");
    expect(helpLine(other)).toBe(" <C-a Tab: Toggle focus>  <C-a: ...>");
    expect(text(press(ctrlA(other), "k")).join("\n")).toContain(" COPY ");
  });

  it("shows on while the process list has the keys, where its keys are the list's", () => {
    const inList = press(ctrlA(copying), "Tab");
    expect(text(inList).join("\n")).toContain(" COPY ");
    expect(helpLine(inList)).toContain("<q: Quit>");
    expect(focusedBox(press(inList, "v"))).toBe("Terminal");
  });

  it("leaves zoom when its key starts it there", () => {
    const zoomed = press(focused, "z");
    const state = press(ctrlA(zoomed), "[");
    expect(state.zoomed).toBe(false);
    expect(helpLine(state)).toContain("<c: Copy selected text>");
  });

  it("ends when muxa is opened again after Detach", () => {
    const reopened = acted(copying, { type: "detach" }, { type: "reopen" });
    expect(text(reopened).join("\n")).not.toContain("COPY");
    expect(focusedBox(reopened)).toBe("Tasks");
  });
});

describe("a drag of the mouse over the output", () => {
  it("starts copy mode and selects from the pressed cell to the one under the pointer", () => {
    const pressed = act(focused, down(9, 35));
    expect(text(pressed).join("\n")).not.toContain("COPY");
    const dragged = act(pressed, drag(10, 33));
    expect(text(dragged).join("\n")).toContain(" COPY ");
    expect(selectedText(dragged)).toBe(`${lineBefore.slice(4)}\n${lastLine.slice(0, 3)}`);
    expect(cursor(dragged)).toEqual({ row: 9, column: 2 });
    expect(selectedText(act(dragged, drag(9, 37)))).toBe(lineBefore.slice(4, 7));
  });

  it("selects against the reading order too", () => {
    const state = acted(focused, down(10, 33), drag(9, 35));
    expect(selectedText(state)).toBe(`${lineBefore.slice(4)}\n${lastLine.slice(0, 3)}`);
  });

  it("keeps the selection after the release, for a copy with c", () => {
    const released = acted(focused, down(9, 31), drag(9, 33), { type: "mouse-up" });
    expect(selectedText(released)).toBe("GET");
    expect(act(released, drag(10, 40))).toBe(released);
    expect(helpLine(press(released, "c"))).toBe(" <C-a Tab: Toggle focus>  <C-a: ...>");
  });

  it("goes on from the nearest cell of the pane while the pointer is outside it", () => {
    const state = acted(focused, down(9, 35), drag(9, 5));
    expect(selectedText(state)).toBe(lineBefore.slice(0, 5));
    expect(selectedText(act(state, drag(9, 200)))).toBe(lineBefore.slice(4));
  });

  it("scrolls the output a row for each time it is on the top row, until the first row of the output", () => {
    const pressed = act(focused, down(5, 40));
    const once = act(pressed, drag(1, 40));
    expect(text(once)[1]).toContain(" COPY -1 ");
    const top = acted(once, drag(1, 40), drag(1, 40), drag(1, 40));
    expect(text(top)[1]).toContain(" COPY -4 ");
    expect(act(top, drag(1, 40))).toBe(top);
    expect(selectedText(top)?.split("\n")[0]).toBe("");
    // And back down on the bottom row
    expect(text(act(top, drag(11, 40)))[1]).toContain(" COPY -3 ");
  });

  it("keeps the end of the selection under the pointer while the wheel scrolls", () => {
    const dragged = acted(focused, down(9, 31), drag(9, 33));
    const scrolled = act(dragged, { type: "scroll", rows: 2 });
    // The pointer rests on its cell, which now shows the row from two rows above
    expect(cursor(scrolled)).toEqual({ row: 8, column: 2 });
    expect(selectedText(scrolled)).toBe("ST /api/cart 201\nDELETE /api/cart/notebook 204\nG");
  });

  it("puts the start of the selection on a pressed cell in copy mode, and the selection so far is gone", () => {
    const released = acted(focused, down(9, 31), drag(9, 33), { type: "mouse-up" });
    const pressed = act(released, down(3, 50));
    expect(selectedText(pressed)).toBeUndefined();
    expect(cursor(pressed)).toEqual({ row: 2, column: 19 });
  });

  it("selects nothing from a press on the process list, the borders, the quit menu or the closed screen", () => {
    expect(acted(focused, down(2, 5), drag(5, 40))).toBe(focused);
    const menu = act(focused, { type: "open-quit-menu" });
    expect(acted(menu, down(5, 40), drag(6, 45))).toBe(menu);
    const closed = act(focused, { type: "quit" });
    expect(acted(closed, down(5, 40), drag(6, 45))).toBe(closed);
  });

  it("selects in zoom, which stays", () => {
    const zoomed = act(focused, { type: "zoom" });
    const state = acted(zoomed, down(4, 1), drag(4, 3));
    expect(state.zoomed).toBe(true);
    expect(text(state)[2]).toContain(" COPY ");
    expect(selectedText(state)).toBe("rea");
    expect(press(state, "Escape").zoomed).toBe(true);
    expect(press(state, "Escape", "Escape").zoomed).toBe(false);
  });
});

describe("the End key", () => {
  it("goes back to the end of the output from the process list", () => {
    const up = press(focused, "PageUp");
    expect(text(up)).not.toEqual(text(focused));
    expect(text(press(up, "End"))).toEqual(text(focused));
  });

  it("takes the end of a selection to the bottom row, and keeps its start", () => {
    const selecting = press(focused, "v", "ArrowUp", "ArrowUp", "v", "ArrowRight", "ArrowUp");
    const { start } = selecting.processes[0]?.copy ?? {};
    const copy = press(selecting, "End").processes[0]?.copy;
    expect(copy?.start).toEqual(start);
    expect(copy?.end).toEqual({ x: 1, y: (start?.y ?? 0) + 2 });
  });
});

describe("the mouse button", () => {
  it("that goes down on a border of the output ends the press before it", () => {
    const pane = frame(focused).outputPane;
    if (!pane) throw new Error("no output pane");
    const pressed = act(focused, { type: "mouse-down", row: pane.top, column: pane.left });
    const next = act(pressed, { type: "mouse-down", row: 0, column: pane.right });
    expect(next.pointer).toBeUndefined();
    const drag = { type: "mouse-drag", row: pane.top + 2, column: pane.left + 2 } as const;
    expect(act(next, drag)).toBe(next);
  });

  it("that comes up with no press before it changes nothing", () => {
    expect(act(focused, { type: "mouse-up" })).toBe(focused);
  });
});

it("Ctrl with the key of an entry in the quit menu stays the browser's", () => {
  expect(keyAction(press(focused, "q"), "x", true)).toBeUndefined();
});
