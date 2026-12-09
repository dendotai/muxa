// Compares the product page's simulated screen with the screen the real muxa draws, so a change
// of the real screen's texts or colours fails here until the page follows it.
//
// Compared, in the first frame: the menu icon and the project name of the top line, with the top
// line's ground; the titles "Tasks", "Terminal" and "Help", with the colours of a focused and an
// unfocused title and border; each process list row (tab name, status word, their colours, the
// selected row's ground); the screen's ground; and, for each key in the page's help line, its
// text and the colours of the help line's parts. After a stop: the status word DOWN and its colour.
//
// Not compared: the sizes, since the real screen is a grid of cells and the page lays out boxes
// with CSS, which also draws the borders that the real screen draws as characters; the word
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
  type Frame,
  frame,
  initialScreen,
  processListTitle,
  sampleProject,
  tabNames,
  // biome-ignore lint/style/noRestrictedImports: the rules of the page are a module of another app, reached through its index.ts
} from "../../../../../apps/web/src/simulated-screen";

vi.setConfig({ testTimeout: 20000 });

let cwd: string | undefined;
afterEach(() => {
  if (cwd) cleanupFixture(cwd);
  cwd = undefined;
});

/** A stretch of one screen line that is drawn in one style */
type Run = { text: string; color: string; ground: string; bold: boolean };

const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

/** The screen after `raw`, as the runs of each line. dekit sets every colour as RGB */
async function screenRuns(raw: string): Promise<Run[][]> {
  const screen = new Terminal({ cols: 120, rows: 30, allowProposedApi: true });
  await new Promise<void>((resolve) => screen.write(raw, resolve));
  const lines: Run[][] = [];
  for (let y = 0; y < screen.rows; y++) {
    const line = screen.buffer.active.getLine(y);
    const runs: Run[] = [];
    for (let x = 0; line && x < screen.cols; x++) {
      const cell = line.getCell(x);
      if (!cell) continue;
      const style = {
        color: hex(cell.getFgColor()),
        ground: hex(cell.getBgColor()),
        bold: cell.isBold() !== 0,
      };
      const last = runs.at(-1);
      if (
        last &&
        last.color === style.color &&
        last.ground === style.ground &&
        last.bold === style.bold
      ) {
        last.text += cell.getChars() || " ";
      } else {
        runs.push({ text: cell.getChars() || " ", ...style });
      }
    }
    lines.push(runs);
  }
  return lines;
}

function runWith(lines: Run[][], text: string): Run {
  const run = lines.flat().find((candidate) => candidate.text === text);
  if (!run) throw new Error(`The real screen has no "${text}" drawn in one style`);
  return run;
}

/** The run that draws the left edge of the box titled `title` */
function borderBefore(lines: Run[][], title: string): Run {
  const line = lines.find((runs) => runs.some((run) => run.text === title)) ?? [];
  const border = line[line.findIndex((run) => run.text === title) - 1];
  if (!border) throw new Error(`The real screen has no border before "${title}"`);
  return border;
}

/** The process list rows of the real screen, in the shape of the simulated frame's rows */
function realProcessRows(lines: Run[][]) {
  return tabNames.map((tabName) => {
    const line = lines.find((runs) => runs.some((run) => run.text.trim() === tabName)) ?? [];
    const at = line.findIndex((run) => run.text.trim() === tabName);
    const [label, status] = [line[at], line[at + 1]];
    return {
      tabName: label?.text.trim(),
      labelColor: label?.color,
      status: status?.text,
      statusColor: status?.color,
      ground: label?.ground,
    };
  });
}

function simulatedProcessRows(simulated: Frame) {
  return simulated.processList.rows.map((row) => ({
    tabName: row.label.text.trim(),
    labelColor: row.label.color,
    status: row.status.text,
    statusColor: row.status.color,
    ground: row.ground ?? simulated.ground,
  }));
}

/** Each `<key: text>` of a help line */
function helpKeys(row: { text: string }[]) {
  const line = row.map((part) => part.text).join("");
  return [...line.matchAll(/<([^:<>]+): ([^<>]+)>/g)].map(([, key, does]) => ({ key, does }));
}

const styleOf = ({ color, bold }: { color?: string; bold?: boolean }) => ({
  color,
  bold: bold ?? false,
});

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

it("draws the first frame and a stopped process with the real muxa screen's texts and colours", async () => {
  const run = await startSampleProject();
  const real = await screenRuns(run.rawOutput());
  const title = processListTitle(sampleProject.dir, sampleProject.rootPackageJson);
  // The real muxa takes keys from its start, as the page's screen does once it has focus
  const focused = act(initialScreen, { type: "focus" });
  const simulated = frame(focused, title);

  const [menuIcon, projectName] = simulated.topLine.row;
  const realMenuIcon = runWith(real, " ≡ dekit ");
  expect({ ...menuIcon, text: " ≡ dekit " }).toEqual(realMenuIcon);
  expect({ ...projectName, ground: simulated.topLine.ground }).toEqual(
    runWith(real, ` ${sampleProject.dir} `),
  );

  for (const pane of [simulated.processList, simulated.output, simulated.help]) {
    const realTitle = runWith(real, pane.title.text);
    expect(styleOf(pane.title), pane.title.text).toEqual(styleOf(realTitle));
    expect(pane.border, pane.title.text).toBe(borderBefore(real, pane.title.text).color);
    expect(simulated.ground).toBe(realTitle.ground);
  }
  expect(simulated.processList.title.text).toBe(" Tasks ");
  expect(simulated.output.title.text).toBe(" Terminal ");
  expect(simulated.help.title.text).toBe(" Help ");

  expect(simulatedProcessRows(simulated)).toEqual(realProcessRows(real));

  const realHelp =
    real.find((runs) => runs.some((candidate) => candidate.text === "Restart")) ?? [];
  const keys = helpKeys(simulated.help.row);
  expect(keys.length).toBeGreaterThan(0);
  expect(helpKeys(realHelp).filter(({ key }) => keys.some((item) => item.key === key))).toEqual(
    keys,
  );
  for (const span of simulated.help.row) {
    // The real line draws every "<", ":" and ">" in one colour, and joins the ">" and "<" of two keys
    const realText = /^[ <>:]+$/.test(span.text) ? ": " : span.text;
    expect(span.color, span.text).toBe(runWith([realHelp], realText).color);
  }

  run.type("x");
  await run.waitFor(/api:dev\s+DOWN/);
  const stopped = frame(act(focused, { type: "stop" }), title);
  expect(simulatedProcessRows(stopped)).toEqual(realProcessRows(await screenRuns(run.rawOutput())));

  expect(await quit(run)).toBe(0);
});
