// Compares the product page's simulated screen with the screen the real muxa draws, so a change
// of the real screen's texts or colours fails here until the page follows it. Both are grids of
// cells 120 columns wide, and a cell is compared by its character, colour, ground and weight.
//
// The page leaves the real screen's top line out on purpose, so its boxes start at its first row:
// a row of the panes counted from the top is compared with the real row one below it
// (`underTopLine`). Rows counted from the last row have no such offset, and zoom has none either,
// since the real zoom draws its tip line in the top line's row.
//
// Compared, in the first frame: every cell of the row with the titles "Tasks" and "Terminal", of
// the bottom border of the two panes, and of the top and bottom border of the help line's box, so
// the box-drawing characters, the place of each title and the colours of a focused and an
// unfocused box; every cell of the process list's rows, borders included, with the left border of the
// output pane (tab name, status word and its column, the selected row's ground) and of the first
// row below them; the side borders of the help line; and each key of the page's help line, cell
// by cell. After a stop: the process list's rows again, with the status word DOWN.
//
// In zoom: every cell of the tip line, of the row with the title "Terminal" and of the bottom
// border, and the side borders of the first output row.
//
// With the quit menu open: every cell of the menu's box, so its place in the row, its title, the
// key, name and text of each entry and the selected entry's ground, first with the first entry
// selected and then with the second, except the colours of Switch project's key and name, which
// the page draws dim since it has no other runner; and behind the menu, in their dimmed colours,
// the row with the titles, the process list's rows and the keys of the help line.
//
// With the keys in the output: after Ctrl+A, each key of the page's help line; after Tab, every
// cell of the row with the titles and of the bottom border of the panes, so the colours of the
// two boxes, the process list's rows, and each key of the help line. In copy mode: each key of the
// help line, every cell of the COPY badge, and the colours of the selected cells and of the cells
// beside them, after a selection with the keys and after one with a drag of the mouse.
//
// Not compared: the real screen's first row, the top line; the count of rows, since the page's
// screen is lower than the real one; the output pane's lines, which are the sample project's own,
// so of a selected cell its colours and not its character; the real help line's other keys, which
// the page does not take; the colour of a failed status, since no process of the page fails; the
// cursor, which the terminal draws and no cell holds; scrolling, since the outputs differ; what a
// quit menu entry does, since the page has no runner to stop or to leave running; and the copy
// itself, since the real one writes to the clipboard of the machine that runs the test.
import { setTimeout as sleep } from "node:timers/promises";
import {
  cleanupFixture,
  createPackageJson,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { runInTerminal, type TerminalRun } from "@tests/helpers/terminal-runner";
import { Terminal } from "@xterm/headless";
import { afterEach, expect, it, vi } from "vitest";
import {
  act,
  frame,
  initialScreen,
  type ScreenAction,
  type ScreenState,
  sampleProject,
  // biome-ignore lint/style/noRestrictedImports: the rules of the page are a module of another app, reached through its index.ts
} from "../../../../../apps/web/src/simulated-screen";

vi.setConfig({ testTimeout: 20000 });

let cwd: string | undefined;
afterEach(() => {
  if (cwd) cleanupFixture(cwd);
  cwd = undefined;
});

type Cell = { char: string; color: string; ground: string; bold: boolean };

const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

/** The screen after `raw`, as the cells of each line. dekit sets every colour as RGB */
async function realScreen(raw: string): Promise<Cell[][]> {
  const screen = new Terminal({ cols: 120, rows: 30, allowProposedApi: true });
  await new Promise<void>((resolve) => screen.write(raw, resolve));
  return Array.from({ length: screen.rows }, (_, y) => {
    const line = screen.buffer.active.getLine(y);
    return Array.from({ length: screen.cols }, (_, x) => {
      const cell = line?.getCell(x);
      return {
        char: cell?.getChars() || " ",
        color: hex(cell?.getFgColor() ?? 0),
        ground: hex(cell?.getBgColor() ?? 0),
        bold: Boolean(cell?.isBold()),
      };
    });
  });
}

function simulatedScreen(state: ScreenState): Cell[][] {
  return frame(state).rows.map((row) =>
    row.flatMap(({ text, color = "", ground = "", bold = false }) =>
      [...text].map((char) => ({ char, color, ground, bold })),
    ),
  );
}

const textOf = (cells: Cell[]) => cells.map((cell) => cell.char).join("");

/** The row at `index`; a negative index counts from the last row */
function row(screen: Cell[][], index: number): Cell[] {
  const cells = screen.at(index);
  if (!cells) throw new Error(`The screen has no row ${index}`);
  return cells;
}

/** The cells that draw `text` in a row */
function cellsOf(cells: Cell[], text: string): Cell[] {
  const at = textOf(cells).indexOf(text);
  if (at < 0) throw new Error(`"${text}" is not in "${textOf(cells).trimEnd()}"`);
  return cells.slice(at, at + text.length);
}

/** The real row that draws what the page draws in its row `index` of the panes, counted from the top */
const underTopLine = (real: Cell[][], index: number) => row(real, index + 1);

// The process list's box and the left border of the output pane
const processListEnd = 31;

/**
 * Runs `compare` on the real screen until it passes. dekit draws a frame in several writes, so
 * the text `waitFor` waits for is on screen before the rows below it, and a screen read then
 * holds half a frame.
 */
async function onRealScreen(
  run: TerminalRun,
  step: string,
  compare: (real: Cell[][]) => void,
): Promise<void> {
  const timeout = 5000;
  const deadline = Date.now() + timeout;
  for (;;) {
    const real = await realScreen(run.rawOutput());
    try {
      compare(real);
      return;
    } catch (error) {
      if (Date.now() > deadline) {
        const rows = real.map((cells) => textOf(cells).trimEnd()).join("\n");
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(
          `${step}: the real muxa screen differs after ${timeout}ms: ${reason}\nIts rows:\n${rows}`,
          { cause: error },
        );
      }
    }
    await sleep(25);
  }
}

async function startSampleProject(): Promise<TerminalRun> {
  cwd = createTempWorkspace(sampleProject.dir);
  createPackageJson(cwd, ".", sampleProject.dir, { workspaces: ["api", "web"] });
  createPackageJson(cwd, "api", "api", { scripts: { dev: "sleep 30" } });
  createPackageJson(cwd, "web", "web", { scripts: { dev: "sleep 30" } });
  const run = runInTerminal(["-s", "api", "dev", "-s", "web", "dev", "-c", "sleep 30", "db"], {
    cwd,
  });
  await run.waitFor(/api:dev\s+UP[\s\S]*web:dev\s+UP[\s\S]*db\s+UP[\s\S]*<r: Restart>/);
  return run;
}

it("draws the first frame, a stopped process, zoom and the quit menu with the real muxa screen's cells", async () => {
  const run = await startSampleProject();
  // The real muxa takes keys from its start, as the page's screen does once it has focus
  const focused = act(initialScreen, { type: "focus" });
  const simulated = simulatedScreen(focused);

  await onRealScreen(run, "The first frame", (real) => {
    expect(textOf(row(simulated, 0))).toMatch(/^┌ Tasks ─+┐┌ Terminal ─+┐$/);
    expect(row(simulated, 0)).toEqual(underTopLine(real, 0));
    for (const index of [1, 2, 3, 4]) {
      expect(row(simulated, index).slice(0, processListEnd)).toEqual(
        underTopLine(real, index).slice(0, processListEnd),
      );
      expect(row(simulated, index).at(-1)).toEqual(underTopLine(real, index).at(-1));
    }

    // From the last row up: the help line's box, and the bottom border of the two panes above it
    expect(row(simulated, -4)).toEqual(row(real, -4));
    expect(textOf(row(simulated, -3))).toMatch(/^┌ Help ─+┐$/);
    expect(row(simulated, -3)).toEqual(row(real, -3));
    expect(row(simulated, -1)).toEqual(row(real, -1));
    const [help, realHelp] = [row(simulated, -2), row(real, -2)];
    expect([help.at(0), help.at(-1)]).toEqual([realHelp.at(0), realHelp.at(-1)]);
    const keys = textOf(help).match(/<[^<>]+>/g) ?? [];
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) expect(cellsOf(help, key), key).toEqual(cellsOf(realHelp, key));
    // In the real line's order
    expect(keys.map((key) => textOf(realHelp).indexOf(key))).toEqual(
      keys.map((key) => textOf(realHelp).indexOf(key)).sort((a, b) => a - b),
    );
  });

  run.type("x");
  await run.waitFor(/api:dev\s+DOWN/);
  const stoppedState = act(focused, { type: "stop" });
  const stopped = simulatedScreen(stoppedState);
  await onRealScreen(run, "After a stop", (realStopped) => {
    for (const index of [1, 2, 3]) {
      expect(row(stopped, index).slice(0, processListEnd)).toEqual(
        underTopLine(realStopped, index).slice(0, processListEnd),
      );
    }
  });

  run.type("z");
  await run.waitFor(/To exit zoom mode/);
  const zoomed = simulatedScreen(act(stoppedState, { type: "zoom" }));
  await onRealScreen(run, "In zoom", (realZoomed) => {
    expect(textOf(row(zoomed, 0)).trimEnd()).toBe(" To exit zoom mode press C-a Tab");
    expect(row(zoomed, 0)).toEqual(row(realZoomed, 0));
    expect(textOf(row(zoomed, 1))).toMatch(/^┌ Terminal ─+┐$/);
    expect(row(zoomed, 1)).toEqual(row(realZoomed, 1));
    expect(row(zoomed, -1)).toEqual(row(realZoomed, -1));
    expect([row(zoomed, 2).at(0), row(zoomed, 2).at(-1)]).toEqual([
      row(realZoomed, 2).at(0),
      row(realZoomed, 2).at(-1),
    ]);
  });

  // Ctrl+A and Tab leave zoom, as the tip line says
  run.type("\x01\tq");
  await run.waitFor(/Save and quit/);
  const menuState = act(stoppedState, { type: "open-quit-menu" });
  for (const [entry, state] of [menuState, act(menuState, { type: "quit-menu-next" })].entries()) {
    const menu = simulatedScreen(state);
    await onRealScreen(run, `The quit menu with entry ${entry + 1} selected`, (realMenu) => {
      const top = menu.findIndex((cells) => textOf(cells).includes("┌ Quit "));
      const realTop = realMenu.findIndex((cells) => textOf(cells).includes("┌ Quit "));
      const [left, right] = [
        textOf(row(menu, top)).indexOf("┌ Quit "),
        textOf(row(menu, top)).indexOf("┐") + 1,
      ];
      expect(right - left).toBeGreaterThan(0);
      const names = ["Quit", "Save and quit", "Detach", "Switch project"];
      for (const [index, name] of ["Quit", ...names, ""].entries()) {
        const [cells, realCells] = [
          row(menu, top + index).slice(left, right),
          row(realMenu, realTop + index).slice(left, right),
        ];
        expect(textOf(cells), name).toContain(name);
        if (name === "Switch project") {
          expect(textOf(cells)).toBe(textOf(realCells));
          const text = "go to another runner";
          expect(cellsOf(cells, text)).toEqual(cellsOf(realCells, text));
          expect([cells.at(0), cells.at(-1)]).toEqual([realCells.at(0), realCells.at(-1)]);
        } else {
          expect(cells, name).toEqual(realCells);
        }
      }

      expect(row(menu, 0)).toEqual(underTopLine(realMenu, 0));
      for (const index of [1, 2, 3]) {
        expect(row(menu, index).slice(0, left)).toEqual(
          underTopLine(realMenu, index).slice(0, left),
        );
      }
      for (const key of textOf(row(menu, -2)).match(/<[^<>]+>/g) ?? []) {
        expect(cellsOf(row(menu, -2), key), key).toEqual(cellsOf(row(realMenu, -2), key));
      }
    });
    run.type("j");
  }

  run.type("x");
  expect(await run.exited()).toBe(0);
});

it("draws the output with the keys, the keys after Ctrl+A and copy mode with the real muxa screen's cells", async () => {
  const run = await startSampleProject();
  const focused = act(initialScreen, { type: "focus" });
  const acted = (state: ScreenState, ...actions: ScreenAction[]) => actions.reduce(act, state);
  /** Each key of the page's help line, cell by cell */
  const expectHelpKeys = (simulated: Cell[][], real: Cell[][]) => {
    const keys = textOf(row(simulated, -2)).match(/<[^<>]+>/g) ?? [];
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(cellsOf(row(simulated, -2), key), key).toEqual(cellsOf(row(real, -2), key));
    }
  };
  const colorsOf = (cells: Cell[]) =>
    cells.map(({ color, ground, bold }) => ({ color, ground, bold }));
  // The output pane's cells of a row, between its borders
  const output = (cells: Cell[]) => cells.slice(processListEnd, -1);

  run.type("\x01");
  await run.waitFor(/Focus task list/);
  const afterCtrlA = simulatedScreen(act(focused, { type: "prefix" }));
  await onRealScreen(run, "After Ctrl+A", (real) => {
    expect(textOf(row(afterCtrlA, -2))).toContain("<[: Enter copy mode>");
    expectHelpKeys(afterCtrlA, real);
  });

  run.type("\t");
  await run.waitFor(/<C-a: \.\.\.>/);
  const inOutputState = act(focused, { type: "toggle-focus" });
  const inOutput = simulatedScreen(inOutputState);
  await onRealScreen(run, "With the keys in the output", (real) => {
    expect(row(inOutput, 0)).toEqual(underTopLine(real, 0));
    for (const index of [1, 2, 3, 4]) {
      // Up to the left border of the output pane: the cell after it holds the cursor
      expect(row(inOutput, index).slice(0, processListEnd)).toEqual(
        underTopLine(real, index).slice(0, processListEnd),
      );
      expect(row(inOutput, index).at(-1)).toEqual(underTopLine(real, index).at(-1));
    }
    expect(row(inOutput, -4)).toEqual(row(real, -4));
    expectHelpKeys(inOutput, real);
  });

  run.type("\x01[");
  await run.waitFor(/Leave copy mode/);
  const copyingState = act(inOutputState, { type: "enter-copy-mode" });
  const copying = simulatedScreen(copyingState);
  await onRealScreen(run, "In copy mode", (real) => {
    expect(textOf(row(copying, 1).slice(-7))).toBe(" COPY │");
    expect(row(copying, 1).slice(-7)).toEqual(underTopLine(real, 1).slice(-7));
    expectHelpKeys(copying, real);
  });

  // The cursor starts on the bottom row of the pane, the row above the panes' bottom border
  run.type("kvkll");
  const selecting = simulatedScreen(
    acted(
      copyingState,
      { type: "copy-move", to: "up" },
      { type: "start-selection" },
      { type: "copy-move", to: "up" },
      { type: "copy-move", to: "right" },
      { type: "copy-move", to: "right" },
    ),
  );
  await onRealScreen(run, "A selection with the keys", (real) => {
    // From the third cell of a row to its end, and the first cell of the row below; the cursor is on the third cell
    const [upper, realUpper] = [output(row(selecting, -7)), output(row(real, -7))];
    expect(upper.at(3)?.ground).toBe("#39c5cf");
    expect(colorsOf(upper.slice(3))).toEqual(colorsOf(realUpper.slice(3)));
    expect(realUpper.slice(0, 2).some((cell) => cell.ground === "#39c5cf")).toBe(false);
    expect(colorsOf(output(row(selecting, -6)).slice(0, 1))).toEqual(
      colorsOf(output(row(real, -6)).slice(0, 1)),
    );
    expect(output(row(real, -6)).at(1)?.ground).not.toBe("#39c5cf");
    expect(output(row(selecting, -6)).at(1)?.ground).not.toBe("#39c5cf");
  });

  // Escape leaves copy mode. Then a press of the mouse on a cell and a drag to a cell two rows
  // below it: the real screen has the top line above the page's first row
  // The texts `waitFor` could wait for were on the screen before, so the screen itself tells
  const leaveCopyMode = async () => {
    run.type("\x1b");
    await onRealScreen(run, "After Escape in copy mode", (real) => {
      expect(textOf(underTopLine(real, 1))).not.toContain("COPY");
    });
  };
  await leaveCopyMode();
  const sgr = (code: number, column: number, pageRow: number, end: string) =>
    `\x1b[<${code};${column + 1};${pageRow + 2}${end}`;
  run.type(sgr(0, 35, 4, "M") + sgr(32, 40, 6, "M"));
  const dragged = simulatedScreen(
    acted(
      inOutputState,
      { type: "mouse-down", row: 4, column: 35 },
      { type: "mouse-drag", row: 6, column: 40 },
    ),
  );
  await onRealScreen(run, "A selection with the mouse", (real) => {
    const selection = (cells: Cell[]) => output(cells).map((cell) => cell.ground === "#39c5cf");
    for (const index of [3, 4, 5, 6, 7]) {
      // The cell under the pointer holds the cursor
      const but = (cells: boolean[]) => cells.filter((_, at) => index !== 6 || at !== 40 - 31);
      expect(but(selection(row(dragged, index))), `row ${index}`).toEqual(
        but(selection(underTopLine(real, index))),
      );
    }
    expect(selection(row(dragged, 4)).indexOf(true)).toBe(35 - 31);
    expect(selection(row(dragged, 6)).lastIndexOf(true)).toBe(40 - 31 - 1);
    expect(row(dragged, 1).slice(-7)).toEqual(underTopLine(real, 1).slice(-7));
  });
  run.type(sgr(0, 40, 6, "m"));

  // Ctrl+A and q opens the quit menu from the output
  await leaveCopyMode();
  run.type("\x01q");
  await run.waitFor(/Save and quit/);
  run.type("x");
  expect(await run.exited()).toBe(0);
});
