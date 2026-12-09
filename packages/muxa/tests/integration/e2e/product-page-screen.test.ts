// Compares the product page's simulated screen with the screen the real muxa draws, so a change
// of the real screen's texts or colours fails here until the page follows it. Both are grids of
// cells 120 columns wide, and a cell is compared by its character, colour, ground and weight.
//
// Compared, in the first frame: the menu icon and the project name of the top line, with the top
// line's ground; every cell of the row with the titles "Tasks" and "Terminal", of the bottom
// border of the two panes, and of the top and bottom border of the help line's box, so the
// box-drawing characters, the place of each title and the colours of a focused and an unfocused
// box; every cell of the process list's rows, borders included, with the left border of the
// output pane (tab name, status word and its column, the selected row's ground) and of the first
// row below them; the side borders of the help line; and each key of the page's help line, cell
// by cell. After a stop: the process list's rows again, with the status word DOWN.
//
// Not compared: the count of rows, since the page's screen is lower than the real one; the word
// "dekit" and the version in the top line, which the page leaves out on purpose; the output
// pane's lines, which are the sample project's own; the real help line's other keys, which the
// page does not take; and the colour of a failed status, since no process of the page fails.
import {
  cleanupFixture,
  createPackageJson,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { quit, runInTerminal, type TerminalRun } from "@tests/helpers/terminal-runner";
import { Terminal } from "@xterm/headless";
import { afterEach, expect, it, vi } from "vitest";
import {
  act,
  frame,
  initialScreen,
  processListTitle,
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
  const title = processListTitle(sampleProject.dir, sampleProject.rootPackageJson);
  return frame(state, title).rows.map((row) =>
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

// The process list's box and the left border of the output pane
const processListEnd = 31;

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

it("draws the first frame and a stopped process with the real muxa screen's cells", async () => {
  const run = await startSampleProject();
  const real = await realScreen(run.rawOutput());
  // The real muxa takes keys from its start, as the page's screen does once it has focus
  const focused = act(initialScreen, { type: "focus" });
  const simulated = simulatedScreen(focused);

  const projectName = ` ${sampleProject.dir} `;
  expect(cellsOf(row(simulated, 0), " ≡ ")).toEqual(cellsOf(row(real, 0), " ≡ "));
  expect(cellsOf(row(simulated, 0), projectName)).toEqual(cellsOf(row(real, 0), projectName));
  expect(row(simulated, 0).at(60)).toEqual(row(real, 0).at(60));

  expect(textOf(row(simulated, 1))).toMatch(/^┌ Tasks ─+┐┌ Terminal ─+┐$/);
  expect(row(simulated, 1)).toEqual(row(real, 1));
  for (const index of [2, 3, 4, 5]) {
    expect(row(simulated, index).slice(0, processListEnd)).toEqual(
      row(real, index).slice(0, processListEnd),
    );
    expect(row(simulated, index).at(-1)).toEqual(row(real, index).at(-1));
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

  run.type("x");
  await run.waitFor(/api:dev\s+DOWN/);
  const stopped = simulatedScreen(act(focused, { type: "stop" }));
  const realStopped = await realScreen(run.rawOutput());
  for (const index of [2, 3, 4]) {
    expect(row(stopped, index).slice(0, processListEnd)).toEqual(
      row(realStopped, index).slice(0, processListEnd),
    );
  }

  expect(await quit(run)).toBe(0);
});
