import {
  databaseLine,
  firstRequestLines,
  startLines,
  stopLines,
  type TabName,
  tabNames,
} from "./sample-project";
import { box, type Cell, cellsOf, colors, dimmed, fit, type Row, rowOf, wrap } from "./styled-text";

export type ScreenState = {
  selected: TabName;
  /** Whether keys reach the screen. The real muxa has the keyboard from its start; the page gets it with a click or a Tab. */
  focused: boolean;
  /** `scrolledBack` counts the rows between the end of the output and the last row shown */
  processes: Record<TabName, { up: boolean; output: Row[]; scrolledBack: number }>;
  zoomed: boolean;
  /** Ctrl+A was pressed in zoom, so the next key is a command of the screen */
  prefixed: boolean;
  /** The selected entry of the quit menu, while it is open */
  quitMenuEntry?: number;
  size: ScreenSize;
  /** Set once a quit menu entry closed the screen, with the processes that Detach left running */
  closed?: { leftRunning: TabName[] };
};

export type ScreenAction =
  | { type: "select"; tabName: TabName }
  /** The panel holds this many cells */
  | ({ type: "resize" } & ScreenSize)
  /** `rows` up, towards the start of the output, or down when negative */
  | { type: "scroll"; rows: number }
  | {
      type:
        | "select-next"
        | "select-previous"
        | "start"
        | "stop"
        | "restart"
        | "page-up"
        | "page-down"
        | "zoom"
        | "prefix"
        | "clear-prefix"
        | "leave-zoom"
        | "open-quit-menu"
        | "close-quit-menu"
        | "quit-menu-next"
        | "quit-menu-previous"
        | "quit"
        | "detach"
        | "reopen"
        | "focus"
        | "blur";
    };

/** The grid of the screen, in character cells */
export type ScreenSize = { columns: number; rows: number };
/** The size of the first frame. The real muxa's tests draw it 120 cells wide, so its rows compare cell by cell. */
export const defaultSize: ScreenSize = { columns: 120, rows: 16 };
/**
 * The real muxa draws at any size and cuts what does not fit. This is the smallest size that cuts
 * nothing but the help line: the quit menu's width, and the three boxes with a row per process.
 */
export const minimumSize: ScreenSize = { columns: 66, rows: 9 };
// The real process list is this wide on a screen of any width
const processListWidth = 30;
// The top line, the help line's box below the panes, and the borders of the pane
const outputHeight = ({ rows }: ScreenSize) => rows - 1 - 3 - 2;
// Older lines are dropped, so the state stays small however long a visitor plays.
const keptLineCount = 100;

export const initialScreen: ScreenState = {
  selected: "api:dev",
  focused: false,
  zoomed: false,
  prefixed: false,
  size: defaultSize,
  processes: {
    "api:dev": {
      up: true,
      output: [...startLines("api:dev", true), ...firstRequestLines],
      scrolledBack: 0,
    },
    "web:dev": { up: true, output: startLines("web:dev", true), scrolledBack: 0 },
    db: { up: true, output: startLines("db", true), scrolledBack: 0 },
  },
};

/** New output shows the end of the output again, as the real muxa does after a start. */
function print(state: ScreenState, tabName: TabName, lines: Row[]): ScreenState {
  const process = state.processes[tabName];
  const output = [...process.output, ...lines].slice(-keptLineCount);
  return {
    ...state,
    processes: { ...state.processes, [tabName]: { ...process, output, scrolledBack: 0 } },
  };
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

/** The output of the selected process as its pane shows it, a longer line on several rows, and where it stands */
function shownOutput(state: ScreenState) {
  const { columns, rows: rowCount } = state.size;
  const width = state.zoomed ? columns - 2 : columns - processListWidth - 2;
  const height = state.zoomed ? rowCount - 1 - 2 : outputHeight(state.size);
  const { output, scrolledBack } = state.processes[state.selected];
  // The row below the last line is the one the process prints its next line on
  const rows = [...output.flatMap((line) => wrap(line, width)), []];
  const furthestBack = Math.max(0, rows.length - height);
  const back = Math.min(scrolledBack, furthestBack);
  const end = rows.length - back;
  return { width, height, furthestBack, back, rows: rows.slice(Math.max(0, end - height), end) };
}

/** The same state when the output is at that end already, so the page scrolls instead. */
function scroll(state: ScreenState, rows: number): ScreenState {
  if (state.closed || state.quitMenuEntry !== undefined) return state;
  const { back, furthestBack } = shownOutput(state);
  const scrolledBack = Math.min(furthestBack, Math.max(0, back + rows));
  if (scrolledBack === back) return state;
  const process = state.processes[state.selected];
  return {
    ...state,
    processes: { ...state.processes, [state.selected]: { ...process, scrolledBack } },
  };
}

// The texts are the real muxa's. The page has no other runner, so Switch project has no action.
const quitEntries: { key: string; name: string; does: string; action?: ScreenAction }[] = [
  { key: "x", name: "Quit", does: "stop everything, don't save", action: { type: "quit" } },
  {
    key: "s",
    name: "Save and quit",
    does: "stop everything, back on the next start",
    action: { type: "quit" },
  },
  { key: "d", name: "Detach", does: "leave everything running", action: { type: "detach" } },
  { key: "r", name: "Switch project", does: "go to another runner" },
];

function reopen(state: ScreenState): ScreenState {
  // The runner of a detached screen runs on, so its processes are as they were; any other start is a new one
  if (!state.closed?.leftRunning.length) {
    return { ...initialScreen, focused: state.focused, size: state.size };
  }
  const processes = { ...state.processes };
  for (const tabName of tabNames) processes[tabName] = { ...processes[tabName], scrolledBack: 0 };
  return { ...state, closed: undefined, processes };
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
    case "scroll":
      return scroll(state, action.rows);
    // A page keeps one row of the last one in sight, as the real muxa does
    case "page-up":
      return scroll(state, shownOutput(state).height - 1);
    case "page-down":
      return scroll(state, 1 - shownOutput(state).height);
    case "zoom":
      return { ...state, zoomed: true };
    case "prefix":
      return { ...state, prefixed: true };
    case "clear-prefix":
      return { ...state, prefixed: false };
    case "leave-zoom":
      return { ...state, zoomed: false, prefixed: false };
    case "open-quit-menu":
      return { ...state, quitMenuEntry: 0 };
    case "close-quit-menu":
      return { ...state, quitMenuEntry: undefined };
    case "quit-menu-next":
      return { ...state, quitMenuEntry: ((state.quitMenuEntry ?? 0) + 1) % quitEntries.length };
    case "quit-menu-previous":
      return {
        ...state,
        quitMenuEntry: ((state.quitMenuEntry ?? 0) + quitEntries.length - 1) % quitEntries.length,
      };
    case "quit":
      return { ...state, quitMenuEntry: undefined, closed: { leftRunning: [] } };
    case "detach":
      return {
        ...state,
        quitMenuEntry: undefined,
        closed: { leftRunning: tabNames.filter((tabName) => state.processes[tabName].up) },
      };
    case "reopen":
      return state.closed ? reopen(state) : state;
    case "resize": {
      const columns = Math.max(minimumSize.columns, action.columns);
      const rows = Math.max(minimumSize.rows, action.rows);
      if (columns === state.size.columns && rows === state.size.rows) return state;
      return { ...state, size: { columns, rows } };
    }
    case "focus":
      return { ...state, focused: true };
    case "blur":
      return { ...state, focused: false, prefixed: false };
  }
}

type Key = { key: string; alsoKey?: string; action: ScreenAction };

// The help line is built from this list, so it names only keys that work. The texts and the order are the real muxa's.
const keys: (Key & { does: string })[] = [
  { key: "q", does: "Quit", action: { type: "open-quit-menu" } },
  { key: "j", alsoKey: "ArrowDown", does: "Next", action: { type: "select-next" } },
  { key: "k", alsoKey: "ArrowUp", does: "Prev", action: { type: "select-previous" } },
  { key: "s", does: "Start", action: { type: "start" } },
  { key: "x", does: "Stop", action: { type: "stop" } },
  { key: "r", does: "Restart", action: { type: "restart" } },
  { key: "z", does: "Zoom", action: { type: "zoom" } },
];

// The real help line is cut at the screen's edge before it names these
const scrollKeys: Key[] = [
  { key: "PageUp", action: { type: "page-up" } },
  { key: "PageDown", action: { type: "page-down" } },
];

const quitMenuKeys: Key[] = [
  { key: "j", alsoKey: "ArrowDown", action: { type: "quit-menu-next" } },
  { key: "k", alsoKey: "ArrowUp", action: { type: "quit-menu-previous" } },
  { key: "q", alsoKey: "Escape", action: { type: "close-quit-menu" } },
];

const actionOf = (list: Key[], key: string) =>
  list.find((entry) => entry.key === key || entry.alsoKey === key)?.action;

/**
 * What a key does on the screen; `key` is a `KeyboardEvent.key`, and `ctrl` whether the Control
 * key is down. Undefined for a key the screen leaves to the browser.
 */
export function keyAction(state: ScreenState, key: string, ctrl = false): ScreenAction | undefined {
  if (state.zoomed && !state.closed && state.quitMenuEntry === undefined) {
    // In the real zoom every key but Ctrl+A goes to the process, and the page types into none.
    // Escape is the page's own way out, for a visitor who cannot read "C-a Tab".
    if (ctrl) return key === "a" ? { type: "prefix" } : undefined;
    if (state.prefixed) return { type: key === "Tab" ? "leave-zoom" : "clear-prefix" };
    return key === "Escape" ? { type: "leave-zoom" } : undefined;
  }
  if (ctrl) return undefined;
  if (state.closed) return key === "Enter" ? { type: "reopen" } : undefined;
  if (state.quitMenuEntry === undefined) return actionOf([...keys, ...scrollKeys], key);
  if (key === "Enter") return quitEntries[state.quitMenuEntry]?.action;
  const entry = quitEntries.find((candidate) => candidate.key === key);
  return entry ? entry.action : actionOf(quitMenuKeys, key);
}

export type Frame = {
  columns: number;
  /** The ground around the grid, where the panel is wider than the grid */
  ground: string;
  /** Each row is exactly `columns` cells wide, and each span has every colour set */
  rows: Row[];
  /** What a click on the cells `from` up to `to` of a row does */
  clicks: { row: number; from: number; to: number; action: ScreenAction }[];
  /** The cells that show the output, where the wheel scrolls it: rows `top` up to `bottom`, columns `left` up to `right` */
  outputPane?: { top: number; bottom: number; left: number; right: number };
};

const ground: string = colors.ground;
const cells = (row: Row, rowGround: string = ground) => cellsOf(row, rowGround);

function listText(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** The terminal after muxa left it: muxa's own line after Detach, and the page's line on how to start again. */
function closedFrame(leftRunning: TabName[], { columns, rows }: ScreenSize): Frame {
  const lines: Row[] = [
    ...(leftRunning.length
      ? [
          [
            {
              text: `${listText(leftRunning)} ${leftRunning.length === 1 ? "keeps" : "keep"} running. Run muxa here to open them again.`,
            },
          ],
        ]
      : []),
    [{ text: "Press Enter or click here to run muxa again.", color: colors.dim }],
  ];
  return {
    columns,
    ground,
    rows: Array.from({ length: rows }, (_, index) =>
      rowOf(fit(cells(lines[index] ?? []), columns, ground)),
    ),
    clicks: Array.from({ length: rows }, (_, row) => ({
      row,
      from: 0,
      to: columns,
      action: { type: "reopen" },
    })),
  };
}

function outputBox(state: ScreenState, focused: boolean): Cell[][] {
  const { width, height, rows } = shownOutput(state);
  return box(
    { title: "Terminal", focused, width: width + 2 },
    Array.from({ length: height }, (_, index) => cells(rows[index] ?? [])),
    ground,
  );
}

function zoomGrid(state: ScreenState): Cell[][] {
  const tip = cells(
    [{ text: " To exit zoom mode press " }, { text: "C-a Tab", color: colors.key }],
    colors.selectedRow,
  );
  const grid = [
    fit(tip, state.size.columns, colors.selectedRow),
    ...outputBox(state, state.focused),
  ];
  const { rows, back } = shownOutput(state);
  // The process has the keyboard in zoom, so its cursor shows: a block on the row of its next line
  const cursorRow = grid[1 + rows.length];
  if (cursorRow && state.focused && back === 0 && state.processes[state.selected].up) {
    cursorRow[1] = { char: " ", color: ground, ground: colors.text, bold: false };
  }
  return grid;
}

function panesGrid(state: ScreenState, processListTitle: string): Cell[][] {
  const { columns } = state.size;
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
    Array.from({ length: outputHeight(state.size) }, (_, index) => processRows[index] ?? []),
    ground,
  );
  const output = outputBox(state, false);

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

  return [topLine, ...processList.map((row, index) => [...row, ...(output[index] ?? [])]), ...help];
}

/** The quit menu in the middle of the grid, over the rest of the screen in its dimmed colours */
function underQuitMenu(grid: Cell[][], selectedEntry: number): Cell[][] {
  const nameWidth = Math.max(...quitEntries.map(({ name }) => name.length)) + 4;
  const doesWidth = Math.max(...quitEntries.map(({ does }) => does.length));
  const lines = quitEntries.map(({ key, name, does, action }, index) => {
    const selected = index === selectedEntry;
    // An entry with no action on the page is drawn in the dim colour, as a locked one
    const color = action ? colors.text : colors.dim;
    return cells(
      [
        { text: "  " },
        { text: key, color: action ? colors.key : colors.dim },
        { text: "  " },
        { text: name, color, bold: selected },
        { text: " ".repeat(nameWidth - name.length) },
        { text: does, color: colors.dim },
        { text: " ".repeat(doesWidth - does.length + 2) },
      ],
      selected ? colors.selectedRow : colors.menuGround,
    );
  });
  const menu = box(
    { title: "Quit", focused: true, width: (lines[0]?.length ?? 0) + 2 },
    lines,
    colors.menuGround,
  );
  const top = Math.floor((grid.length - menu.length) / 2);
  const left = Math.floor(((grid[0]?.length ?? 0) - (menu[0]?.length ?? 0)) / 2);
  return grid.map((row, rowIndex) =>
    row.map(
      (cell, column) =>
        menu[rowIndex - top]?.[column - left] ?? {
          ...cell,
          color: dimmed(cell.color),
          ground: dimmed(cell.ground),
        },
    ),
  );
}

/** What the screen shows: every cell with its colours, as the real muxa draws them. */
export function frame(state: ScreenState, processListTitle: string): Frame {
  const { columns } = state.size;
  if (state.closed) return closedFrame(state.closed.leftRunning, state.size);
  const grid = state.zoomed ? zoomGrid(state) : panesGrid(state, processListTitle);
  if (state.quitMenuEntry !== undefined) {
    return {
      columns,
      ground: dimmed(ground),
      rows: underQuitMenu(grid, state.quitMenuEntry).map(rowOf),
      clicks: [],
    };
  }
  const { width, height } = shownOutput(state);
  // Below the top line and the top border of the box
  const top = 2;
  const left = state.zoomed ? 1 : processListWidth + 1;
  return {
    columns,
    ground,
    rows: grid.map(rowOf),
    clicks: state.zoomed
      ? []
      : tabNames.map((tabName, index) => ({
          row: top + index,
          from: 1,
          to: processListWidth - 1,
          action: { type: "select", tabName },
        })),
    outputPane: { top, bottom: top + height, left, right: left + width },
  };
}
