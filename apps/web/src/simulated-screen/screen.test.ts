import { describe, expect, it } from "vitest";
import { firstProcesses, type SampleProcess } from "./sample-project";
import {
  act,
  defaultSize,
  frame,
  initialScreen,
  keyAction,
  type ProgramLine,
  running,
  type ScreenState,
} from "./screen";
import { colors, dimmed, rowText } from "./styled-text";

function press(state: ScreenState, ...keys: string[]): ScreenState {
  return keys.reduce((current, key) => {
    const action = keyAction(current, key);
    if (!action) throw new Error(`The screen takes no key "${key}"`);
    return act(current, action);
  }, state);
}

const shown = (state: ScreenState) => frame(state);
const text = (state: ScreenState) => shown(state).rows.map(rowText);

/** The process list as a visitor reads it: one line per process, and which line is selected */
const processList = (state: ScreenState) =>
  shown(state)
    .rows.slice(1, 4)
    .map((row) => {
      const selected = row.some((span) => span.ground === colors.selectedRow);
      return `${selected ? ">" : " "}${rowText(row).slice(1, 29).replace(/ +/g, " ").trimEnd()}`;
    });

/** The rows of the output pane, in the panes or in zoom */
const outputRows = (state: ScreenState) =>
  state.zoomed
    ? text(state)
        .slice(2, 15)
        .map((line) => line.slice(1, 119).trimEnd())
    : text(state)
        .slice(1, 12)
        .map((line) => line.slice(31, 119).trimEnd());

/** The lines of the output pane, without the blank rows below them */
function output(state: ScreenState): string[] {
  const lines = outputRows(state);
  while (lines.at(-1) === "") lines.pop();
  return lines;
}

const apiStartLines = [
  "",
  "> dev",
  "> tsx watch src/server.ts",
  "",
  "ready  api listening on http://localhost:3000",
  "db     connected to postgres://localhost:5432/shop",
];
const apiRequestLines = [
  "GET /api/products 200",
  "GET /api/cart 200",
  "GET /api/products/notebook 200",
  "GET /api/cart 200",
  "POST /api/cart 201",
  "DELETE /api/cart/notebook 204",
  "GET /api/products 200",
  "GET /api/cart 200",
];

const dbStartLines = [
  "LOG:  starting PostgreSQL 18.1",
  'LOG:  listening on IPv4 address "0.0.0.0", port 5432',
  "LOG:  database system is ready to accept connections",
];
const dbShutdownLines = [
  "LOG:  received fast shutdown request",
  "LOG:  database system is shut down",
];

describe("the first frame", () => {
  it("is a grid of 16 rows, each 120 cells wide", () => {
    expect(defaultSize).toEqual({ columns: 120, rows: 16 });
    expect(text(initialScreen).map((line) => line.length)).toEqual(Array(16).fill(120));
  });

  it("starts at the top border of the boxes, with no top line above it, behind the quit menu too", () => {
    for (const state of [initialScreen, press(initialScreen, "q")]) {
      expect(text(state)[0]).toMatch(/^┌ Tasks ─+┐┌ Terminal ─+┐$/);
    }
  });

  it("draws the boxes Tasks, Terminal and Help with box-drawing characters, the title in the top border", () => {
    const lines = text(initialScreen);
    expect(lines[0]).toBe(`┌ Tasks ${"─".repeat(21)}┐┌ Terminal ${"─".repeat(78)}┐`);
    expect(lines[11]).toBe(`│${" ".repeat(28)}││${" ".repeat(88)}│`);
    expect(lines[12]).toBe(`└${"─".repeat(28)}┘└${"─".repeat(88)}┘`);
    expect(lines[13]).toBe(`┌ Help ${"─".repeat(112)}┐`);
    expect(lines[15]).toBe(`└${"─".repeat(118)}┘`);
  });

  it("puts a status word at the right edge of the process list, and fills the selected row with its ground", () => {
    const stopped = shown(press(initialScreen, "x"));
    expect(
      stopped.rows
        .slice(1, 3)
        .map(rowText)
        .map((line) => line.slice(0, 31)),
    ).toEqual(["│ api:dev               DOWN ││", "│ web:dev                 UP ││"]);
    const selected = stopped.rows[1]?.filter((span) => span.ground === colors.selectedRow) ?? [];
    expect(rowText(selected)).toHaveLength(28);
  });

  it("lists the three processes as UP, with the first selected and the end of its output shown", () => {
    expect(processList(initialScreen)).toEqual(["> api:dev UP", "  web:dev UP", "  db UP"]);
    expect(outputRows(initialScreen)).toEqual([...apiStartLines.slice(4), ...apiRequestLines, ""]);
  });

  it("lists in the help line the keys that work, and each of them does something", () => {
    const help = text(initialScreen)[14]?.slice(1, 119).trimEnd() ?? "";
    expect(help).toBe(
      " <C-a Tab: Toggle focus>  <q: Quit>  <j: Next>  <k: Prev>  <s: Start>  <x: Stop>  <r: Restart>  <z: Zoom>",
    );
    const [first, ...others] = [...help.matchAll(/<(.+?): /g)].map(([, key]) => key ?? "");
    // The first is a sequence: Ctrl+A, and then Tab
    expect(first).toBe("C-a Tab");
    const afterCtrlA = act(initialScreen, keyAction(initialScreen, "a", true) ?? { type: "blur" });
    expect(keyAction(afterCtrlA, "Tab")).toEqual({ type: "toggle-focus" });
    for (const key of others) expect(keyAction(initialScreen, key), key).toBeDefined();
  });
});

describe("selecting", () => {
  it("moves down with j and the down arrow, and up with k and the up arrow", () => {
    expect(processList(press(initialScreen, "j"))[1]).toBe("> web:dev UP");
    expect(processList(press(initialScreen, "ArrowDown", "ArrowDown"))[2]).toBe("> db UP");
    expect(processList(press(initialScreen, "j", "j", "k"))[1]).toBe("> web:dev UP");
    expect(processList(press(initialScreen, "j", "ArrowUp"))[0]).toBe("> api:dev UP");
  });

  it("goes round from the first process to the last and back, as the real muxa does", () => {
    expect(processList(press(initialScreen, "k"))[2]).toBe("> db UP");
    expect(processList(press(initialScreen, "k", "j"))[0]).toBe("> api:dev UP");
  });

  it("selects a clicked process and shows its output", () => {
    const click = shown(initialScreen).clicks.find(({ row }) => row === 3);
    expect(click).toMatchObject({ from: 1, to: 29 });
    if (!click) return;
    const state = act(initialScreen, click.action);
    expect(processList(state)[2]).toBe("> db UP");
    expect(output(state)).toEqual(dbStartLines);
  });

  it("leaves any other key to the browser", () => {
    for (const key of ["p", "Q", "Tab", "Enter", "Escape", " ", "J", "c", "h", "l", "["]) {
      expect(keyAction(initialScreen, key), key).toBeUndefined();
    }
    for (const key of ["q", "z", "j", "Tab"]) {
      expect(keyAction(initialScreen, key, true), `Ctrl+${key}`).toBeUndefined();
    }
  });
});

describe("stop, start and restart", () => {
  const dbSelected = press(initialScreen, "j", "j");

  it("shows a stopped db as DOWN, with its shutdown lines below its output", () => {
    const stopped = press(dbSelected, "x");
    expect(processList(stopped)).toEqual(["  api:dev UP", "  web:dev UP", "> db DOWN"]);
    expect(output(stopped)).toEqual([...dbStartLines, ...dbShutdownLines]);
  });

  it("prints the start lines again at a start, below the output so far", () => {
    const started = press(dbSelected, "x", "s");
    expect(processList(started)[2]).toBe("> db UP");
    expect(output(started)).toEqual([...dbStartLines, ...dbShutdownLines, ...dbStartLines]);
  });

  it("prints nothing at a start of a process that runs, or at a stop of a stopped one", () => {
    expect(output(press(dbSelected, "s"))).toEqual(dbStartLines);
    expect(output(press(dbSelected, "x", "x"))).toEqual([...dbStartLines, ...dbShutdownLines]);
  });

  it("stops and starts a process at a restart", () => {
    const restarted = press(dbSelected, "r");
    expect(processList(restarted)[2]).toBe("> db UP");
    expect(output(restarted)).toEqual([...dbStartLines, ...dbShutdownLines, ...dbStartLines]);
  });

  it("starts a stopped process at a restart", () => {
    const restarted = press(initialScreen, "j", "x", "r");
    expect(processList(restarted)[1]).toBe("> web:dev UP");
    expect(output(restarted).slice(-2)).toEqual(["", "  ➜  Local:   http://localhost:5173/"]);
  });

  it("prints no line of its own for a stopped process that prints none", () => {
    const stopped = press(initialScreen, "x");
    expect(processList(stopped)[0]).toBe("> api:dev DOWN");
    expect(outputRows(stopped)).toEqual(outputRows(initialScreen));
  });

  it("prints in api:dev that the database refused, when api:dev starts while db is DOWN", () => {
    const state = press(dbSelected, "x", "j", "r");
    expect(processList(state)).toEqual(["> api:dev UP", "  web:dev UP", "  db DOWN"]);
    expect(output(state).at(-1)).toBe("error  connect ECONNREFUSED 127.0.0.1:5432");
  });

  it("prints in api:dev that it connected, when db starts", () => {
    const state = press(dbSelected, "x", "s", "j");
    expect(output(state).at(-1)).toBe("db     connected to postgres://localhost:5432/shop");
  });

  it("keeps the newest lines in the output pane when a process printed more than the pane holds", () => {
    const state = press(dbSelected, "r", "r", "r");
    const lines = outputRows(state);
    expect(lines.slice(-4)).toEqual([...dbStartLines, ""]);
    expect(lines[0]).toBe(dbShutdownLines[0]);
  });
});

describe("focus", () => {
  it("draws the process list as the focused box only while the screen has focus", () => {
    const style = (state: ScreenState) => {
      const [border, title] = shown(state).rows[0] ?? [];
      return { border: border?.color, title: title?.color, bold: title?.bold };
    };
    const focused = act(initialScreen, { type: "focus" });
    expect(style(initialScreen)).toEqual({ border: "#3d444d", title: "#9198a1", bold: false });
    expect(style(focused)).toEqual({ border: "#6caeff", title: "#f0f6fc", bold: true });
    expect(style(act(focused, { type: "blur" }))).toEqual(style(initialScreen));
  });
});

describe("scrolling", () => {
  const scrolled = (state: ScreenState, rows: number) => act(state, { type: "scroll", rows });

  it("shows the page before with Page Up, less one row, and stops at the first line", () => {
    const up = press(initialScreen, "PageUp");
    expect(outputRows(up)).toEqual([...apiStartLines, ...apiRequestLines.slice(0, 5)]);
    expect(press(up, "PageUp")).toBe(up);
  });

  it("goes back to the end with Page Down, and changes nothing there", () => {
    const up = press(initialScreen, "PageUp");
    expect(outputRows(press(up, "PageDown"))).toEqual(outputRows(initialScreen));
    expect(press(initialScreen, "PageDown")).toBe(initialScreen);
  });

  it("moves by the rows of the wheel, up to each end of the output", () => {
    expect(outputRows(scrolled(initialScreen, 2))[0]).toBe(apiStartLines[2]);
    expect(outputRows(scrolled(initialScreen, 50))[0]).toBe(apiStartLines[0]);
    expect(outputRows(scrolled(scrolled(initialScreen, 2), -50))).toEqual(
      outputRows(initialScreen),
    );
  });

  it("changes nothing when the output is at that end, so the page scrolls", () => {
    expect(scrolled(initialScreen, -1)).toBe(initialScreen);
    const top = scrolled(initialScreen, 50);
    expect(scrolled(top, 1)).toBe(top);
  });

  it("changes nothing for an output that fits its pane", () => {
    const db = press(initialScreen, "k");
    expect(scrolled(db, 1)).toBe(db);
    expect(press(db, "PageUp")).toBe(db);
  });

  it("keeps the place of each process while another is selected", () => {
    const state = press(initialScreen, "PageUp", "j", "k");
    expect(outputRows(state)).toEqual(outputRows(press(initialScreen, "PageUp")));
  });

  it("shows the end of the output again when the process prints", () => {
    const state = press(initialScreen, "PageUp", "r");
    expect(outputRows(state).slice(-3)).toEqual([apiStartLines[4], apiStartLines[5], ""]);
  });

  it("gives the cells of the output pane, where the wheel scrolls", () => {
    expect(shown(initialScreen).outputPane).toEqual({ top: 1, bottom: 12, left: 31, right: 119 });
    expect(shown(press(initialScreen, "z")).outputPane).toEqual({
      top: 2,
      bottom: 15,
      left: 1,
      right: 119,
    });
  });
});

describe("zoom", () => {
  const zoomed = press(act(initialScreen, { type: "focus" }), "z");
  const ctrlA = (state: ScreenState) => {
    const action = keyAction(state, "a", true);
    if (!action) throw new Error("The screen takes no Ctrl+A");
    return act(state, action);
  };

  it("shows the tip line and only the output, in a focused box as wide as the screen", () => {
    const lines = text(zoomed);
    expect(lines[0]?.trimEnd()).toBe(" To exit zoom mode press C-a Tab");
    expect(lines[1]).toBe(`┌ Terminal ${"─".repeat(108)}┐`);
    expect(lines[15]).toBe(`└${"─".repeat(118)}┘`);
    expect(lines.join("\n")).not.toMatch(/Tasks|Help/);
    const [border, title] = shown(zoomed).rows[1] ?? [];
    expect([border?.color, title?.color, title?.bold]).toEqual(["#6caeff", "#f0f6fc", true]);
    expect(shown(zoomed).rows[0]?.map((span) => span.ground)).toEqual([
      "#424a57",
      "#424a57",
      "#424a57",
    ]);
  });

  it("shows more rows of the output than the panes do", () => {
    expect(outputRows(zoomed)).toEqual([...apiStartLines.slice(2), ...apiRequestLines, ""]);
  });

  it("draws the cursor of the process on the row of its next line, while the screen has focus", () => {
    const cursor = (state: ScreenState) =>
      shown(state).rows.flatMap((row, index) =>
        row.some((span) => span.ground === colors.text) ? [index] : [],
      );
    expect(cursor(zoomed)).toEqual([14]);
    expect(cursor(act(zoomed, { type: "blur" }))).toEqual([]);
    expect(cursor(act(zoomed, { type: "scroll", rows: 1 }))).toEqual([]);
    expect(cursor(act(initialScreen, { type: "focus" }))).toEqual([]);
  });

  it("goes back to the panes with Ctrl+A and then Tab, as the tip line says", () => {
    const back = press(ctrlA(zoomed), "Tab");
    expect(text(back)).toEqual(text(act(initialScreen, { type: "focus" })));
  });

  it("leaves a Tab without Ctrl+A to the browser, and forgets Ctrl+A after another key", () => {
    expect(keyAction(zoomed, "Tab")).toBeUndefined();
    expect(keyAction(press(ctrlA(zoomed), "b"), "Tab")).toBeUndefined();
    expect(keyAction(act(ctrlA(zoomed), { type: "blur" }), "Tab")).toBeUndefined();
  });

  it("goes back to the panes with Escape too", () => {
    expect(press(zoomed, "Escape").zoomed).toBe(false);
  });

  it("takes no other key, since every key of the real zoom goes to the process", () => {
    for (const key of ["j", "k", "s", "x", "r", "q", "z", "PageUp", "Enter"]) {
      expect(keyAction(zoomed, key), key).toBeUndefined();
    }
  });
});

describe("the quit menu", () => {
  const menu = press(initialScreen, "q");
  const entries = (state: ScreenState) =>
    shown(state)
      .rows.slice(6, 10)
      .map((row) => {
        const selected = row.some((span) => span.ground === colors.selectedRow);
        return `${selected ? ">" : " "}${rowText(row).slice(28, 92).trimEnd()}`;
      });

  it("opens in the middle of the screen with its four entries, the first selected", () => {
    const lines = text(menu).map((line) => line.slice(27, 93));
    expect(lines[5]).toBe(`┌ Quit ${"─".repeat(58)}┐`);
    expect(lines[10]).toBe(`└${"─".repeat(64)}┘`);
    expect(entries(menu)).toEqual([
      ">  x  Quit              stop everything, don't save",
      "   s  Save and quit     stop everything, back on the next start",
      "   d  Detach            leave everything running",
      "   r  Switch project    go to another runner",
    ]);
  });

  it("dims the screen behind it", () => {
    const behind = shown(menu).rows[0] ?? [];
    const before = shown(initialScreen).rows[0] ?? [];
    expect(behind.map((span) => span.text)).toEqual(before.map((span) => span.text));
    expect(behind.map((span) => span.color)).toEqual(
      before.map((span) => dimmed(span.color ?? "")),
    );
    expect(shown(menu).ground).toBe("#0a0d10");
  });

  it("dims a colour as the real screen does", () => {
    expect(["#161b22", "#d1d7e0", "#6caeff", "#3d444d", "#56d364", "#ffffff"].map(dimmed)).toEqual([
      "#0a0d10",
      "#686b6f",
      "#35567f",
      "#1e2126",
      "#2a6931",
      "#7f7f7f",
    ]);
  });

  it("moves the selection with j, k and the arrows, round from the last entry to the first", () => {
    expect(entries(press(menu, "j"))[1]).toMatch(/^> {2}s/);
    expect(entries(press(menu, "ArrowDown", "ArrowDown"))[2]).toMatch(/^> {2}d/);
    expect(entries(press(menu, "k"))[3]).toMatch(/^> {2}r/);
    expect(entries(press(menu, "k", "j"))[0]).toMatch(/^> {2}x/);
    expect(entries(press(menu, "j", "ArrowUp"))[0]).toMatch(/^> {2}x/);
  });

  it("closes with q and with Escape, and the screen is as before", () => {
    expect(text(press(menu, "q"))).toEqual(text(initialScreen));
    expect(text(press(menu, "Escape"))).toEqual(text(initialScreen));
  });

  it("takes no key of the screen below it, and no scroll", () => {
    for (const key of ["z", "a", "PageUp"]) expect(keyAction(menu, key), key).toBeUndefined();
    expect(act(menu, { type: "scroll", rows: 1 })).toBe(menu);
    expect(shown(menu).clicks.every(({ action }) => action.type === "close-quit-menu")).toBe(true);
    expect(shown(menu).outputPane).toBeUndefined();
  });

  it("draws Switch project as a locked entry, and does nothing for it", () => {
    expect(keyAction(menu, "r")).toBeUndefined();
    expect(keyAction(press(menu, "k"), "Enter")).toBeUndefined();
    const row = shown(menu).rows[9] ?? [];
    expect(row.find((span) => span.text.includes("Switch project"))?.color).toBe(colors.dim);
    expect(row.find((span) => span.text.includes("Detach"))?.color).not.toBe(colors.dim);
  });

  describe.each([
    ["x", "Quit"],
    ["s", "Save and quit"],
  ])("%s, %s", (key) => {
    const closed = press(press(initialScreen, "j", "x"), "q", key);

    it("closes the screen and says how to start again", () => {
      expect(output(closed)).toEqual([]);
      expect(text(closed).map((line) => line.trimEnd())).toEqual([
        "Press Enter or click here to run muxa again.",
        ...Array(15).fill(""),
      ]);
    });

    it("starts muxa again with Enter or a click, with every process UP as at the first start", () => {
      expect(text(press(closed, "Enter"))).toEqual(text(initialScreen));
      const click = shown(closed).clicks.find(({ row }) => row === 7);
      expect(click).toMatchObject({ from: 0, to: 120 });
      if (click) expect(text(act(closed, click.action))).toEqual(text(initialScreen));
    });

    it("takes no other key while closed", () => {
      for (const other of ["q", "j", "s", "z", "PageUp"]) {
        expect(keyAction(closed, other), other).toBeUndefined();
      }
    });
  });

  describe("d, Detach", () => {
    const webStopped = press(initialScreen, "j", "x");
    const detached = press(webStopped, "PageUp", "q", "d");

    it("closes the screen with muxa's line on the processes that keep running", () => {
      expect(
        text(detached)
          .map((line) => line.trimEnd())
          .slice(0, 3),
      ).toEqual([
        "api:dev and db keep running. Run muxa here to open them again.",
        "Press Enter or click here to run muxa again.",
        "",
      ]);
      const one = press(webStopped, "j", "x", "q", "d");
      expect(text(one)[0]?.trimEnd()).toBe(
        "api:dev keeps running. Run muxa here to open them again.",
      );
    });

    it("opens the screen again on the same processes, with a stopped one still DOWN", () => {
      const reopened = press(detached, "Enter");
      expect(processList(reopened)).toEqual(["  api:dev UP", "> web:dev DOWN", "  db UP"]);
      expect(text(reopened)).toEqual(text(webStopped));
    });

    it("runs with Enter on the selected entry", () => {
      expect(text(press(webStopped, "q", "j", "j", "Enter"))).toEqual(text(detached));
    });

    it("is a new start when no process was left running", () => {
      const allStopped = press(initialScreen, "x", "j", "x", "j", "x", "q", "d");
      expect(text(allStopped)[0]?.trimEnd()).toBe("Press Enter or click here to run muxa again.");
      expect(text(press(allStopped, "Enter"))).toEqual(text(initialScreen));
    });
  });
});

describe("a line longer than its pane", () => {
  it("goes on in the next row, and fits one row in zoom when the wider pane holds it", () => {
    const processes = initialScreen.processes.map((process) =>
      process.tabName === "db" ? { ...process, output: [[{ text: "L".repeat(100) }]] } : process,
    );
    const state = press({ ...initialScreen, processes }, "k");
    expect(output(state)).toEqual(["L".repeat(88), "L".repeat(12)]);
    expect(output(press(state, "z"))).toEqual(["L".repeat(100)]);
  });
});

describe("the size of the grid", () => {
  const resized = (state: ScreenState, columns: number, rows: number) =>
    act(state, { type: "resize", columns, rows });
  const sizes = [
    [100, 16],
    [140, 20],
  ] as const;

  it.each(sizes)("draws every frame %i cells wide and %i rows high", (columns, rows) => {
    const state = resized(initialScreen, columns, rows);
    const frames = [
      state,
      press(state, "z"),
      press(state, "q"),
      press(state, "q", "x"),
      press(state, "q", "d"),
    ];
    for (const shownState of frames) {
      expect(shown(shownState).columns).toBe(columns);
      expect(text(shownState).map((line) => line.length)).toEqual(Array(rows).fill(columns));
    }
  });

  it("gives the extra columns to the output pane, and keeps the width of the process list", () => {
    const [narrow, wide] = sizes.map(([columns, rows]) => resized(initialScreen, columns, rows));
    if (!narrow || !wide) throw new Error("No sizes");
    expect(text(narrow)[0]).toBe(`┌ Tasks ${"─".repeat(21)}┐┌ Terminal ${"─".repeat(58)}┐`);
    expect(text(wide)[0]).toBe(`┌ Tasks ${"─".repeat(21)}┐┌ Terminal ${"─".repeat(98)}┐`);
    expect(shown(narrow).outputPane).toEqual({ top: 1, bottom: 12, left: 31, right: 99 });
    expect(shown(wide).outputPane).toEqual({ top: 1, bottom: 16, left: 31, right: 139 });
    expect(text(wide)[17]).toBe(`┌ Help ${"─".repeat(132)}┐`);
  });

  it("puts the quit menu in the middle of the grid, as the real muxa does at these sizes", () => {
    const menuAt = (columns: number, rows: number) => {
      const lines = text(press(resized(initialScreen, columns, rows), "q"));
      const top = lines.findIndex((line) => line.includes("┌ Quit "));
      return { top, left: lines[top]?.indexOf("┌ Quit ") };
    };
    expect(menuAt(100, 30)).toEqual({ top: 12, left: 17 });
    expect(menuAt(140, 30)).toEqual({ top: 12, left: 37 });
    expect(menuAt(121, 16)).toEqual({ top: 5, left: 27 });
  });

  it("scrolls a page of the pane's height at that size", () => {
    const state = resized(initialScreen, 120, 8);
    expect(outputRows(state).slice(0, 3)).toEqual([...apiRequestLines.slice(6), ""]);
    expect(outputRows(press(state, "PageUp")).slice(0, 3)).toEqual(apiRequestLines.slice(4, 7));
    expect(outputRows(press(state, "PageUp", "PageUp")).slice(0, 3)).toEqual(
      apiRequestLines.slice(2, 5),
    );
  });

  it("is never smaller than the size that draws the widest help item and the quit menu's names", () => {
    const small = resized(initialScreen, 20, 3);
    expect(small.size).toEqual({ columns: 36, rows: 8 });
    expect(text(small)).toHaveLength(8);
    expect(text(small).every((row) => row.length === 36)).toBe(true);
    expect(text(press(small, "q")).join("\n")).toContain("s  Save and quit");
  });

  it("keeps its size when muxa starts again, and is the same state at the same size", () => {
    const state = resized(initialScreen, 100, 16);
    expect(press(state, "q", "x", "Enter").size).toEqual({ columns: 100, rows: 16 });
    expect(resized(state, 100, 16)).toBe(state);
  });
});

describe("a new command line", () => {
  const [api, web, db] = firstProcesses;
  if (!api || !web || !db) throw new Error("The sample project starts three processes");
  const run = (state: ScreenState, ...processes: SampleProcess[]) =>
    act(state, { type: "run", processes });

  it("changes nothing when it starts the same processes", () => {
    expect(run(initialScreen, api, web, db)).toBe(initialScreen);
  });

  it("removes a process it leaves out, with its output, and keeps the selected one selected", () => {
    const dbSelected = press(initialScreen, "j", "j");
    const state = run(dbSelected, api, db);
    expect(processList(state).slice(0, 2)).toEqual(["  api:dev UP", "> db UP"]);
    expect(output(state)).toEqual(dbStartLines);
  });

  it("selects the process at the same place when the selected one is gone", () => {
    expect(processList(run(press(initialScreen, "j", "j"), api, web)).slice(0, 2)).toEqual([
      "  api:dev UP",
      "> web:dev UP",
    ]);
    expect(processList(run(press(initialScreen, "j"), api, db))[1]).toBe("> db UP");
  });

  it("renames a process that runs the same command, as it is: stopped, with its output", () => {
    const stopped = press(initialScreen, "x");
    const state = run(stopped, { ...api, tabName: "backend" }, web, db);
    expect(processList(state)).toEqual(["> backend DOWN", "  web:dev UP", "  db UP"]);
    expect(output(state)).toEqual(output(stopped));
  });

  it("follows the order of the command", () => {
    expect(processList(run(press(initialScreen, "x"), db, web, api))).toEqual([
      "  db UP",
      "  web:dev UP",
      "> api:dev DOWN",
    ]);
  });

  it("starts a new process, whose output is its command as a shell echoes it", () => {
    const state = press(run(initialScreen, api, { tabName: "top", command: "htop" }), "j");
    expect(processList(state).slice(0, 2)).toEqual(["  api:dev UP", "> top UP"]);
    expect(output(state)).toEqual(["$ htop"]);
    expect(output(press(state, "r"))).toEqual(["$ htop", "$ htop"]);
  });

  it("prints what the api, the web app and the database print by what they run, whatever their tab names", () => {
    const state = run(
      initialScreen,
      { ...db, tabName: "a" },
      { ...web, tabName: "b" },
      { ...api, tabName: "c" },
    );
    const restarted = press(state, "j", "x", "s");
    expect(output(restarted).slice(-3)).toEqual(dbStartLines);
    expect(output(press(restarted, "k")).at(-1)).toBe(apiStartLines[5]);
  });

  it("starts an api with no database with its error line", () => {
    const state = run(run(initialScreen, web), web, api);
    expect(output(press(state, "j")).at(-1)).toBe("error  connect ECONNREFUSED 127.0.0.1:5432");
  });

  it("lists two processes with one tab name, each selected by its place", () => {
    const state = press(run(initialScreen, api, { ...api }), "j", "x");
    expect(processList(state).slice(0, 2)).toEqual(["  api:dev UP", "> api:dev DOWN"]);
    const click = shown(state).clicks.find(({ row }) => row === 1);
    expect(click && processList(act(state, click.action))[0]).toBe("> api:dev UP");
  });

  it("is what a new start shows after Quit, and what Detach left running", () => {
    const quit = run(press(initialScreen, "q", "x"), api);
    expect(processList(press(quit, "Enter"))).toEqual(["> api:dev UP", " ", " "]);
    const detached = run(press(initialScreen, "x", "q", "d"), web, db);
    expect(text(detached)[0]?.trimEnd()).toBe(
      "web:dev and db keep running. Run muxa here to open them again.",
    );
  });
});

describe("the lines the programs of the sample project print", () => {
  const request: ProgramLine = { program: "api", row: [{ text: "POST /api/cart 201" }] };
  const pageLoad: ProgramLine = { program: "web", row: [{ text: "GET /cart 200 in 4ms" }] };

  it("go to the end of the output of the process that runs the program", () => {
    const printed = act(initialScreen, { type: "print", lines: [pageLoad, request] });
    expect(output(printed).at(-1)).toBe("POST /api/cart 201");
    expect(output(press(printed, "j")).slice(-2)).toEqual([
      "GET / 200 in 12ms",
      "GET /cart 200 in 4ms",
    ]);
  });

  it("go to the process whatever its tab name", () => {
    const renamed = act(initialScreen, {
      type: "run",
      processes: [{ tabName: "shop-api", command: "npm run dev", dir: "api" }],
    });
    expect(output(act(renamed, { type: "print", lines: [request] })).at(-1)).toBe(
      "POST /api/cart 201",
    );
  });

  it("are dropped for a program that is stopped or that no process runs", () => {
    const stopped = press(initialScreen, "x");
    expect(act(stopped, { type: "print", lines: [request] })).toBe(stopped);
    const withoutWeb = act(initialScreen, {
      type: "run",
      processes: firstProcesses.filter(({ dir }) => dir !== "web"),
    });
    expect(act(withoutWeb, { type: "print", lines: [pageLoad] })).toBe(withoutWeb);
  });
});

describe("the programs that run", () => {
  it("are all three at the first frame", () => {
    expect(running(initialScreen)).toEqual({ api: true, web: true, database: true });
  });

  it("are without one whose process is stopped, and with it again after a start", () => {
    const stopped = press(initialScreen, "j", "j", "x");
    expect(running(stopped)).toEqual({ api: true, web: true, database: false });
    expect(running(press(stopped, "s")).database).toBe(true);
  });

  it("are without one that the command line leaves out", () => {
    const withoutWeb = act(initialScreen, {
      type: "run",
      processes: firstProcesses.filter(({ dir }) => dir !== "web"),
    });
    expect(running(withoutWeb)).toEqual({ api: true, web: false, database: true });
  });

  it("are none after a quit, and the same after a detach", () => {
    expect(running(press(initialScreen, "q", "x"))).toEqual({
      api: false,
      web: false,
      database: false,
    });
    expect(running(press(initialScreen, "q", "d")).web).toBe(true);
  });
});
