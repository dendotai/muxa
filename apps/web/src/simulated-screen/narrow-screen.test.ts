import { describe, expect, it } from "vitest";
import { act, frame, initialScreen, keyAction, narrowColumns, type ScreenState } from "./screen";
import { rowSlice, rowText } from "./styled-text";

const at = (columns: number, rows = 16, state: ScreenState = initialScreen) =>
  act(state, { type: "resize", columns, rows });
const text = (state: ScreenState) => frame(state).rows.map(rowText);
/** The width of the process list with its border: up to the corner that ends its top row. */
const listWidth = (state: ScreenState) => (text(state)[0]?.indexOf("┐") ?? -1) + 1;
/** The rows of the help line, inside its box. */
const helpLines = (state: ScreenState) => {
  const rows = text(state);
  return rows.slice(rows.findIndex((row) => row.startsWith("┌ Help")) + 1, -1);
};

describe("the screen under 90 columns", () => {
  it("starts under the width that the constant names", () => {
    expect(narrowColumns).toBe(90);
  });

  it("has a process list as wide as its longest row, and the real 30 cells from 90 columns on", () => {
    expect(listWidth(at(89))).toBe(16);
    expect(listWidth(at(40))).toBe(16);
    expect(listWidth(at(90))).toBe(30);
    expect(listWidth(at(120))).toBe(30);
    expect(text(at(60))[1]).toMatch(/^│ api:dev {3}UP ││/);
  });

  it("keeps the room for DOWN, so the list is as wide with a stopped process", () => {
    const stopped = act(at(60), { type: "stop" });
    expect(listWidth(stopped)).toBe(16);
    expect(text(stopped)[1]).toMatch(/^│ api:dev DOWN ││/);
  });

  it("follows a longer tab name up to the real width", () => {
    const named = (tabName: string) =>
      act(at(60), {
        type: "run",
        processes: [{ tabName, command: "npm run dev", dir: "api" }],
      });
    expect(listWidth(named("backend:dev"))).toBe(20);
    expect(listWidth(named("a-very-long-name-of-a-process:dev"))).toBe(30);
    expect(listWidth(named("a"))).toBe(10);
  });

  it("gives the output the rest of the row, and the wheel its cells", () => {
    expect(frame(at(60)).outputPane).toMatchObject({ left: 17, right: 59 });
    expect(frame(at(120)).outputPane).toMatchObject({ left: 31, right: 119 });
  });

  it("draws every row exactly as wide as the grid", () => {
    for (const columns of [36, 40, 60, 89, 90, 120]) {
      const states = [at(columns), act(at(columns), { type: "zoom" })];
      states.push(act(at(columns), { type: "open-quit-menu" }));
      for (const state of states) {
        expect(text(state).map((row) => row.length)).toEqual(Array(16).fill(columns));
      }
    }
  });

  it("goes on with the help line in the next row before it would cut an item", () => {
    expect(helpLines(at(89)).map((row) => row.slice(1, -1).trim())).toEqual([
      "<C-a Tab: Toggle focus>  <q: Quit>  <j: Next>  <k: Prev>  <s: Start>  <x: Stop>",
      "<r: Restart>  <z: Zoom>",
    ]);
    expect(helpLines(at(60)).map((row) => row.slice(1, -1).trim())).toEqual([
      "<C-a Tab: Toggle focus>  <q: Quit>  <j: Next>  <k: Prev>",
      "<s: Start>  <x: Stop>  <r: Restart>  <z: Zoom>",
    ]);
    expect(helpLines(at(40)).map((row) => row.slice(1, -1).trim())).toEqual([
      "<C-a Tab: Toggle focus>  <q: Quit>",
      "<j: Next>  <k: Prev>  <s: Start>",
      "<x: Stop>  <r: Restart>  <z: Zoom>",
    ]);
  });

  it("takes the rows of a longer help line from the panes", () => {
    expect(frame(at(120)).outputPane).toMatchObject({ top: 1, bottom: 12 });
    expect(frame(at(89)).outputPane).toMatchObject({ top: 1, bottom: 11 });
    expect(frame(at(60)).outputPane).toMatchObject({ top: 1, bottom: 11 });
    expect(frame(at(40)).outputPane).toMatchObject({ top: 1, bottom: 10 });
  });

  it("has the real help line from 90 columns on: one row, which the box's edge cuts", () => {
    const line =
      " <C-a Tab: Toggle focus>  <q: Quit>  <j: Next>  <k: Prev>  <s: Start>  <x: Stop>  <r: Restart>  <z: Zoom>";
    expect(helpLines(at(90))).toEqual([`│${line.slice(0, 88)}│`]);
    expect(helpLines(at(107))).toEqual([`│${line}│`]);
  });

  it("shows the quit menu with its entries' names alone", () => {
    const menu = act(at(40), { type: "open-quit-menu" });
    const rows = text(menu).join("\n");
    expect(rows).toContain("s  Save and quit");
    expect(rows).not.toContain("stop everything");
    expect(text(act(at(90), { type: "open-quit-menu" })).join("\n")).toContain("stop everything");
  });
});

describe("the terminal after muxa left it", () => {
  it("goes on with a line longer than the grid in the next row", () => {
    const detached = act(act(at(40), { type: "open-quit-menu" }), { type: "detach" });
    expect(
      text(detached)
        .slice(0, 4)
        .map((row) => row.trimEnd()),
    ).toEqual([
      "api:dev, web:dev and db keep running. Ru",
      "n muxa here to open them again.",
      "Press Enter or click here to run muxa ag",
      "ain.",
    ]);
  });
});

describe("the buttons of the screen", () => {
  it("are the items of the help line, each with the cells of its text and the action of its key", () => {
    for (const columns of [40, 60, 120]) {
      const state = at(columns);
      const { rows, buttons } = frame(state);
      expect(buttons.map(({ name }) => name)).toEqual([
        "Toggle focus (C-a Tab)",
        "Quit (q)",
        "Next (j)",
        "Prev (k)",
        "Start (s)",
        "Stop (x)",
        "Restart (r)",
        "Zoom (z)",
      ]);
      for (const { row, from, to, action, name } of buttons) {
        const cells = rowText(rowSlice(rows[row] ?? [], from, to));
        const [, does, key] = /^(.+) \((.+)\)$/.exec(name) ?? [];
        expect(cells).toBe(`<${key}: ${does}>`);
        expect(action).toEqual(
          key === "C-a Tab" ? { type: "toggle-focus" } : keyAction(state, key ?? ""),
        );
      }
    }
  });

  it("are the keys of the output when it has the keys, and after Ctrl+A the keys that can follow", () => {
    const names = (state: ScreenState) => frame(state).buttons.map(({ name }) => name);
    const inOutput = act(at(120), { type: "toggle-focus" });
    expect(names(inOutput)).toEqual(["Toggle focus (C-a Tab)", "More keys (C-a)"]);
    const more = frame(inOutput).buttons[1];
    expect(names(act(inOutput, more?.action ?? { type: "blur" })).slice(0, 7)).toEqual([
      "Toggle focus (Tab)",
      "Next (j)",
      "Prev (k)",
      "Focus task list (h)",
      "Focus terminal (l)",
      "Zoom (z)",
      "Enter copy mode ([)",
    ]);
    expect(names(act(inOutput, { type: "enter-copy-mode" }))).toEqual([
      "Select end position (v)",
      "Copy selected text (c)",
      "Leave copy mode (Esc)",
      "More keys (C-a)",
    ]);
  });

  it("are an item of a cut help line as far as it shows, and not one that is cut away", () => {
    const { rows, buttons } = frame(at(90));
    const last = buttons.at(-1);
    expect(last?.name).toBe("Restart (r)");
    expect(rowText(rowSlice(rows[last?.row ?? 0] ?? [], last?.from ?? 0, last?.to ?? 0))).toBe(
      "<r: Re",
    );
  });

  it("are the tip line in zoom, which leaves zoom", () => {
    const zoomed = act(at(60), { type: "zoom" });
    const [button, ...others] = frame(zoomed).buttons;
    expect(others).toEqual([]);
    expect(button).toMatchObject({ row: 0, from: 0, to: 60, action: { type: "leave-zoom" } });
    expect(button && act(zoomed, button.action).zoomed).toBe(false);
  });

  it("are the entries of the quit menu that do something, and a click beside the menu closes it", () => {
    for (const columns of [40, 120]) {
      const menu = act(at(columns), { type: "open-quit-menu" });
      const { rows, buttons, clicks } = frame(menu);
      expect(buttons.map(({ name }) => name.split(":")[0])).toEqual([
        "Quit",
        "Save and quit",
        "Detach",
      ]);
      for (const { row, from, to, name } of buttons) {
        expect(rowText(rowSlice(rows[row] ?? [], from, to))).toContain(name.split(":")[0]);
      }
      expect(buttons[2] && act(menu, buttons[2].action).closed).toEqual({
        leftRunning: ["api:dev", "web:dev", "db"],
      });
      expect(clicks[0] && act(menu, clicks[0].action).quitMenuEntry).toBeUndefined();
    }
  });
});
