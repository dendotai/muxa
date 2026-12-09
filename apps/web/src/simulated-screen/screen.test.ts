import { describe, expect, it } from "vitest";
import { act, frame, initialScreen, keyAction, rowText, type ScreenState } from "./screen";

function press(state: ScreenState, ...keys: string[]): ScreenState {
  return keys.reduce((current, key) => {
    const action = keyAction(key);
    if (!action) throw new Error(`The screen takes no key "${key}"`);
    return act(current, action);
  }, state);
}

const shown = (state: ScreenState) => frame(state, "corner-shop");

/** The process list as a visitor reads it: one line per process, and which line is selected */
const processList = (state: ScreenState) =>
  shown(state).processList.rows.map(
    ({ label, status, ground }) => `${ground ? ">" : " "}${label.text} ${status.text.trim()}`,
  );

/** The lines of the output pane, without the blank rows below them */
function output(state: ScreenState): string[] {
  const lines = shown(state).output.rows.map(rowText);
  while (lines.at(-1) === "") lines.pop();
  return lines;
}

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
  it("shows the menu icon and the project name in the top line, with no word dekit and no version", () => {
    expect(rowText(shown(initialScreen).topLine.row)).toBe(" ≡  corner-shop ");
  });

  it("titles the boxes Tasks, Terminal and Help", () => {
    const { processList: list, output: pane, help } = shown(initialScreen);
    expect([list.title.text, pane.title.text, help.title.text]).toEqual([
      " Tasks ",
      " Terminal ",
      " Help ",
    ]);
  });

  it("lists the three processes as UP, with the first selected and its start lines shown", () => {
    expect(processList(initialScreen)).toEqual(["> api:dev UP", "  web:dev UP", "  db UP"]);
    expect(output(initialScreen)).toEqual([
      "",
      "> dev",
      "> tsx watch src/server.ts",
      "",
      "ready  api listening on http://localhost:3000",
      "db     connected to postgres://localhost:5432/shop",
    ]);
  });

  it("lists in the help line the keys that work, and each of them does something", () => {
    const help = rowText(shown(initialScreen).help.row);
    expect(help).toBe(" <j: Next>  <k: Prev>  <s: Start>  <x: Stop>  <r: Restart>");
    for (const [, key] of help.matchAll(/<(.+?): /g)) expect(keyAction(key ?? "")).toBeDefined();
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
    const state = act(initialScreen, { type: "select", tabName: "db" });
    expect(processList(state)[2]).toBe("> db UP");
    expect(output(state)).toEqual(dbStartLines);
  });

  it("leaves any other key to the browser", () => {
    for (const key of ["q", "z", "Tab", "Enter", " ", "J"]) expect(keyAction(key)).toBeUndefined();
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
    expect(output(stopped)).toEqual(output(initialScreen));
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
    const lines = shown(state).output.rows.map(rowText);
    expect(lines).toHaveLength(shown(initialScreen).output.rows.length);
    expect(lines.slice(-3)).toEqual(dbStartLines);
  });
});

describe("focus", () => {
  it("draws the process list as the focused box only while the screen has focus", () => {
    const style = (state: ScreenState) => {
      const { title, border } = shown(state).processList;
      return { border, title: title.color, bold: title.bold ?? false };
    };
    const focused = act(initialScreen, { type: "focus" });
    expect(style(initialScreen)).toEqual({ border: "#3d444d", title: "#9198a1", bold: false });
    expect(style(focused)).toEqual({ border: "#6caeff", title: "#f0f6fc", bold: true });
    expect(style(act(focused, { type: "blur" }))).toEqual(style(initialScreen));
  });
});
