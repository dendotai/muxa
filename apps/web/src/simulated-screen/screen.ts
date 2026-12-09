import { databaseLine, startLines, stopLines, type TabName, tabNames } from "./sample-project";
import { box, type Cell, cellsOf, colors, fit, type Row, rowOf } from "./styled-text";

export type ScreenState = {
  selected: TabName;
  /** Whether keys reach the screen. The real muxa has the keyboard from its start; the page gets it with a click or a Tab. */
  focused: boolean;
  processes: Record<TabName, { up: boolean; output: Row[] }>;
};

export type ScreenAction =
  | { type: "select"; tabName: TabName }
  | { type: "select-next" | "select-previous" | "start" | "stop" | "restart" | "focus" | "blur" };

/** The grid of the screen, in character cells. The real muxa's tests draw it 120 cells wide, so its rows compare cell by cell. */
export const screenSize = { columns: 120, rows: 16 } as const;
// As wide as the real process list on a screen of 120 columns
const processListWidth = 30;
// The top line, and the help line's box below the panes
const outputRowCount = screenSize.rows - 1 - 3 - 2;
// The output pane never scrolls back, so older lines are dropped.
const keptLineCount = 100;

export const initialScreen: ScreenState = {
  selected: "api:dev",
  focused: false,
  processes: {
    "api:dev": { up: true, output: startLines("api:dev", true) },
    "web:dev": { up: true, output: startLines("web:dev", true) },
    db: { up: true, output: startLines("db", true) },
  },
};

function print(state: ScreenState, tabName: TabName, lines: Row[]): ScreenState {
  const process = state.processes[tabName];
  const output = [...process.output, ...lines].slice(-keptLineCount);
  return { ...state, processes: { ...state.processes, [tabName]: { ...process, output } } };
}

function setUp(state: ScreenState, tabName: TabName, up: boolean): ScreenState {
  const process = state.processes[tabName];
  return { ...state, processes: { ...state.processes, [tabName]: { ...process, up } } };
}

function stop(state: ScreenState, tabName: TabName): ScreenState {
  if (!state.processes[tabName].up) return state;
  return print(setUp(state, tabName, false), tabName, stopLines(tabName));
}

function start(state: ScreenState, tabName: TabName): ScreenState {
  if (state.processes[tabName].up) return state;
  const started = setUp(state, tabName, true);
  const printed = print(started, tabName, startLines(tabName, started.processes.db.up));
  return tabName === "db" && printed.processes["api:dev"].up
    ? print(printed, "api:dev", [databaseLine(true)])
    : printed;
}

function neighbour(selected: TabName, step: 1 | -1): TabName {
  const index = tabNames.indexOf(selected) + step;
  return tabNames[(index + tabNames.length) % tabNames.length] ?? selected;
}

export function act(state: ScreenState, action: ScreenAction): ScreenState {
  switch (action.type) {
    case "select":
      return { ...state, selected: action.tabName };
    case "select-next":
      return { ...state, selected: neighbour(state.selected, 1) };
    case "select-previous":
      return { ...state, selected: neighbour(state.selected, -1) };
    case "start":
      return start(state, state.selected);
    case "stop":
      return stop(state, state.selected);
    case "restart":
      return start(stop(state, state.selected), state.selected);
    case "focus":
      return { ...state, focused: true };
    case "blur":
      return { ...state, focused: false };
  }
}

// The help line is built from this list, so it names only keys that work. The texts are the real muxa's.
const keys: { key: string; alsoKey?: string; does: string; action: ScreenAction }[] = [
  { key: "j", alsoKey: "ArrowDown", does: "Next", action: { type: "select-next" } },
  { key: "k", alsoKey: "ArrowUp", does: "Prev", action: { type: "select-previous" } },
  { key: "s", does: "Start", action: { type: "start" } },
  { key: "x", does: "Stop", action: { type: "stop" } },
  { key: "r", does: "Restart", action: { type: "restart" } },
];

/** What a key does on the screen; `key` is a `KeyboardEvent.key`. Undefined for a key the screen leaves to the browser. */
export function keyAction(key: string): ScreenAction | undefined {
  return keys.find((entry) => entry.key === key || entry.alsoKey === key)?.action;
}

export type Frame = {
  columns: number;
  /** The ground around the grid, where the panel is wider than the grid */
  ground: string;
  /** Each row is exactly `columns` cells wide, and each span has every colour set */
  rows: Row[];
  /** What a click on the cells `from` up to `to` of a row does */
  clicks: { row: number; from: number; to: number; action: ScreenAction }[];
};

/** What the screen shows: every cell with its colours, as the real muxa draws them. */
export function frame(state: ScreenState, processListTitle: string): Frame {
  const ground: string = colors.ground;
  const { columns } = screenSize;
  const cells = (row: Row, rowGround: string = ground) => cellsOf(row, rowGround);
  const dim = (text: string) => ({ text, color: colors.dim });

  const topLine = fit(
    cells(
      [
        { text: " ≡ ", color: colors.menuIcon, ground: colors.menuIconGround, bold: true },
        { text: ` ${processListTitle} `, color: colors.projectName, bold: true },
      ],
      colors.topLineGround,
    ),
    columns,
    colors.topLineGround,
  );

  const processRows = tabNames.map((tabName) => {
    const rowGround = tabName === state.selected ? colors.selectedRow : ground;
    const status = state.processes[tabName].up
      ? cells([{ text: " UP ", color: colors.statusUp }], rowGround)
      : cells([{ text: " DOWN ", color: colors.statusDown }], rowGround);
    const label = cells([{ text: ` ${tabName}` }], rowGround);
    return [...fit(label, processListWidth - 2 - status.length, rowGround), ...status];
  });
  const processList = box(
    { title: "Tasks", focused: state.focused, width: processListWidth },
    Array.from({ length: outputRowCount }, (_, index) => processRows[index] ?? []),
    ground,
  );

  // The row below the last line is the one the process prints its next line on
  const lines = [...state.processes[state.selected].output, []].slice(-outputRowCount);
  const output = box(
    { title: "Terminal", focused: false, width: columns - processListWidth },
    Array.from({ length: outputRowCount }, (_, index) => cells(lines[index] ?? [])),
    ground,
  );

  const help = box(
    { title: "Help", focused: false, width: columns },
    [
      cells(
        keys.flatMap(({ key, does }, index) => [
          dim(index === 0 ? " <" : "  <"),
          { text: key, color: colors.key },
          dim(": "),
          { text: does, color: colors.text },
          dim(">"),
        ]),
      ),
    ],
    ground,
  );

  const grid: Cell[][] = [
    topLine,
    ...processList.map((row, index) => [...row, ...(output[index] ?? [])]),
    ...help,
  ];
  return {
    columns,
    ground,
    rows: grid.map(rowOf),
    clicks: tabNames.map((tabName, index) => ({
      // Below the top line and the top border of the process list
      row: 2 + index,
      from: 1,
      to: processListWidth - 1,
      action: { type: "select", tabName },
    })),
  };
}
