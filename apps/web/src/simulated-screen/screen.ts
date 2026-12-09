import {
  databaseLine,
  firstPageLines,
  firstProcesses,
  firstRequestLines,
  type Program,
  programOf,
  runsApi,
  runsDatabase,
  type SampleProcess,
  startLines,
  stopLines,
} from "./sample-project";
import { box, type Cell, cellsOf, colors, dimmed, fit, type Row, rowOf, wrap } from "./styled-text";

/** `scrolledBack` counts the rows between the end of the output and the last row shown */
type RunProcess = SampleProcess & { up: boolean; output: Row[]; scrolledBack: number };

export type ScreenState = {
  /** The place of the selected process in `processes` */
  selected: number;
  /** Whether keys reach the screen. The real muxa has the keyboard from its start; the page gets it with a click or a Tab. */
  focused: boolean;
  /** In the order of the command; two can have one tab name, so a process is known by its place */
  processes: RunProcess[];
  zoomed: boolean;
  /** Ctrl+A was pressed in zoom, so the next key is a command of the screen */
  prefixed: boolean;
  /** The selected entry of the quit menu, while it is open */
  quitMenuEntry?: number;
  size: ScreenSize;
  /** Set once a quit menu entry closed the screen, with the processes that Detach left running */
  closed?: { leftRunning: string[] };
};

export type ScreenAction =
  /** The process at this place in the process list */
  | { type: "select"; index: number }
  /** The command line now starts these processes */
  | { type: "run"; processes: SampleProcess[] }
  /** A new start of muxa with the first command, at the size the screen has and with the focus where it is */
  | { type: "reset" }
  /** Each program prints a row, in this order; a program that no running process runs prints nothing */
  | { type: "print"; lines: ProgramLine[] }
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

export type ProgramLine = { program: Program; row: Row };

/** The grid of the screen, in character cells */
export type ScreenSize = { columns: number; rows: number };
/** The size of the first frame. The real muxa's tests draw it 120 cells wide, so its rows compare cell by cell. */
export const defaultSize: ScreenSize = { columns: 120, rows: 16 };
/**
 * Under this many columns the screen leaves the real muxa's layout, which has no room there: the
 * process list is as narrow as its rows, the help line goes on in the next row before it would cut
 * an item, and the quit menu has only its entries' names. From this many columns on, every cell is
 * the real muxa's.
 */
export const narrowColumns = 90;
const isNarrow = ({ columns }: ScreenSize) => columns < narrowColumns;

/** The smallest grid: as wide as the widest item of the help line and the quit menu's names, and as high as a wide grid needs for a row per process. */
export const minimumSize: ScreenSize = { columns: 36, rows: 8 };
// The real process list is this wide on a screen of any width
const processListWidth = 30;
// A row of the process list ends with this or with " UP "
const widestStatus = " DOWN ";

/** The width of the process list with its border: the real one, or on a narrow screen its longest row, and its title at least. */
function listWidth({ size, processes }: ScreenState): number {
  if (!isNarrow(size)) return processListWidth;
  const longestName = Math.max(0, ...processes.map(({ tabName }) => tabName.length));
  const rowWidth = 1 + longestName + widestStatus.length;
  return Math.min(processListWidth, Math.max(rowWidth, " Tasks ".length + 1) + 2);
}

type HelpItem = Key & { does: string; from: number; to: number };

/**
 * The help line as rows of its items, each with the cells `from` up to `to` it takes inside the
 * box. The real one is one row, which every screen that is not narrow has room for; a narrow
 * screen starts a new row before an item that does not fit.
 */
function helpRows(size: ScreenSize): HelpItem[][] {
  const room = size.columns - 2;
  const rows: HelpItem[][] = [[]];
  for (const key of keys) {
    const row = rows.at(-1) ?? [];
    const from = row.length === 0 ? 1 : (row.at(-1)?.to ?? 0) + 2;
    const to = from + `<${key.key}: ${key.does}>`.length;
    if (isNarrow(size) && row.length > 0 && to > room) {
      rows.push([{ ...key, from: 1, to: 1 + to - from }]);
    } else {
      row.push({ ...key, from, to });
    }
  }
  return rows;
}

// The help line's box below the panes, and the borders of the pane
const outputHeight = (size: ScreenSize) => size.rows - (helpRows(size).length + 2) - 2;
// Older lines are dropped, so the state stays small however long a visitor plays.
const keptLineCount = 100;

const databaseUp = (processes: RunProcess[]) =>
  processes.some((process) => process.up && runsDatabase(process));

const firstLines: Partial<Record<Program, Row[]>> = { api: firstRequestLines, web: firstPageLines };

/** Each process as a new start of muxa shows it; the preview has loaded its first page by then. */
function firstStart(list: SampleProcess[]): RunProcess[] {
  const withDatabase = list.some(runsDatabase);
  return list.map((process) => {
    const program = programOf(process);
    return {
      ...process,
      up: true,
      output: [...startLines(process, withDatabase), ...((program && firstLines[program]) || [])],
      scrolledBack: 0,
    };
  });
}

export const initialScreen: ScreenState = {
  selected: 0,
  focused: false,
  zoomed: false,
  prefixed: false,
  size: defaultSize,
  processes: firstStart(firstProcesses),
};

/** Whether the screen is as a new start of muxa with the first command shows it, at any size and with or without the focus. */
export function isFirstScreen(state: ScreenState): boolean {
  const first: ScreenState = { ...initialScreen, size: state.size, focused: state.focused };
  const keys = new Set([...Object.keys(first), ...Object.keys(state)]) as Set<keyof ScreenState>;
  return [...keys].every((key) => state[key] === first[key]);
}

/** How many processes run and how many are stopped; a quit stopped every process. */
export function processCounts(state: ScreenState): { running: number; stopped: number } {
  const quit = state.closed !== undefined && state.closed.leftRunning.length === 0;
  const running = quit ? 0 : state.processes.filter(({ up }) => up).length;
  return { running, stopped: state.processes.length - running };
}

function changed(state: ScreenState, index: number, change: Partial<RunProcess>): ScreenState {
  return {
    ...state,
    processes: state.processes.map((process, at) =>
      at === index ? { ...process, ...change } : process,
    ),
  };
}

/** New output shows the end of the output again, as the real muxa does after a start. */
function print(state: ScreenState, index: number, lines: Row[]): ScreenState {
  const output = [...(state.processes[index]?.output ?? []), ...lines].slice(-keptLineCount);
  return changed(state, index, { output, scrolledBack: 0 });
}

/** The place of the first running process that runs the program; a quit stopped every process. */
function runningAt(state: ScreenState, program: Program): number {
  if (state.closed && state.closed.leftRunning.length === 0) return -1;
  return state.processes.findIndex((process) => process.up && programOf(process) === program);
}

/** Which programs of the sample project run. A program that no process runs is stopped. */
export function running(state: ScreenState): Record<Program, boolean> {
  return {
    api: runningAt(state, "api") >= 0,
    web: runningAt(state, "web") >= 0,
    database: runningAt(state, "database") >= 0,
  };
}

function printLines(state: ScreenState, lines: ProgramLine[]): ScreenState {
  return lines.reduce((current, { program, row }) => {
    const at = runningAt(current, program);
    return at < 0 ? current : print(current, at, [row]);
  }, state);
}

function stop(state: ScreenState, index: number): ScreenState {
  const process = state.processes[index];
  if (!process?.up) return state;
  return print(changed(state, index, { up: false }), index, stopLines(process));
}

function start(state: ScreenState, index: number): ScreenState {
  const process = state.processes[index];
  if (!process || process.up) return state;
  const started = changed(state, index, { up: true });
  const printed = print(started, index, startLines(process, databaseUp(started.processes)));
  if (!runsDatabase(process)) return printed;
  return printed.processes.reduce(
    (current, other, at) =>
      other.up && runsApi(other) ? print(current, at, [databaseLine(true)]) : current,
    printed,
  );
}

const sameRun = (a: SampleProcess, b: SampleProcess) => a.command === b.command && a.dir === b.dir;

/**
 * The screen once the command line starts `list`: a process that runs what one ran before is that
 * one, under its new tab name; any other is new and starts; one that `list` leaves out is gone.
 */
function run(state: ScreenState, list: SampleProcess[]): ScreenState {
  const left = [...state.processes];
  const kept = list.map((process) => {
    const at = left.findIndex((old) => sameRun(old, process));
    return at < 0 ? undefined : left.splice(at, 1)[0];
  });
  const same =
    left.length === 0 &&
    kept.every((old, at) => old === state.processes[at] && old?.tabName === list[at]?.tabName);
  if (same) return state;
  // A database that stays is as it was, and a new one starts
  const withDatabase = list.some((process, at) => runsDatabase(process) && (kept[at]?.up ?? true));
  const processes = list.map(
    (process, at): RunProcess =>
      kept[at]
        ? { ...kept[at], tabName: process.tabName }
        : { ...process, up: true, output: startLines(process, withDatabase), scrolledBack: 0 },
  );
  const selectedBefore = state.processes[state.selected];
  const selected = kept.findIndex((old) => old !== undefined && old === selectedBefore);
  return {
    ...state,
    processes,
    selected: selected < 0 ? Math.min(state.selected, processes.length - 1) : selected,
    closed: state.closed?.leftRunning.length
      ? { leftRunning: processes.filter(({ up }) => up).map(({ tabName }) => tabName) }
      : state.closed,
  };
}

function neighbour(state: ScreenState, step: 1 | -1): number {
  const count = state.processes.length;
  return (state.selected + step + count) % count;
}

/** The output of the selected process as its pane shows it, a longer line on several rows, and where it stands */
function shownOutput(state: ScreenState) {
  const { columns, rows: rowCount } = state.size;
  const width = state.zoomed ? columns - 2 : columns - listWidth(state) - 2;
  const height = state.zoomed ? rowCount - 1 - 2 : outputHeight(state.size);
  const { output = [], scrolledBack = 0 } = state.processes[state.selected] ?? {};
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
  return changed(state, state.selected, { scrolledBack });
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
    return {
      ...initialScreen,
      focused: state.focused,
      size: state.size,
      processes: firstStart(
        state.processes.map(({ tabName, command, dir }) => ({ tabName, command, dir })),
      ),
    };
  }
  const processes = state.processes.map((process) => ({ ...process, scrolledBack: 0 }));
  return { ...state, closed: undefined, processes };
}

export function act(state: ScreenState, action: ScreenAction): ScreenState {
  switch (action.type) {
    case "select":
      return action.index < state.processes.length ? { ...state, selected: action.index } : state;
    case "run":
      return run(state, action.processes);
    case "reset":
      return isFirstScreen(state)
        ? state
        : { ...initialScreen, size: state.size, focused: state.focused };
    case "print":
      return printLines(state, action.lines);
    case "select-next":
      return { ...state, selected: neighbour(state, 1) };
    case "select-previous":
      return { ...state, selected: neighbour(state, -1) };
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
        closed: {
          leftRunning: state.processes.filter(({ up }) => up).map(({ tabName }) => tabName),
        },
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
  /**
   * The cells that are a button, for a visitor with no keyboard: each does what its key does, and
   * `name` says so to a reader of the screen. The cells look as the real muxa draws them.
   */
  buttons: { row: number; from: number; to: number; action: ScreenAction; name: string }[];
  /** The cells that show the output, where the wheel scrolls it: rows `top` up to `bottom`, columns `left` up to `right` */
  outputPane?: { top: number; bottom: number; left: number; right: number };
};

const ground: string = colors.ground;
const cells = (row: Row, rowGround: string = ground) => cellsOf(row, rowGround);

function listText(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** The terminal after muxa left it: muxa's own line after Detach, and the page's line on how to start again. */
function closedFrame(leftRunning: string[], { columns, rows }: ScreenSize): Frame {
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
  // A terminal goes on with a longer line in its next row
  const shown = lines.flatMap((line) => wrap(line, columns));
  return {
    columns,
    ground,
    rows: Array.from({ length: rows }, (_, index) =>
      rowOf(fit(cells(shown[index] ?? []), columns, ground)),
    ),
    clicks: Array.from({ length: rows }, (_, row) => ({
      row,
      from: 0,
      to: columns,
      action: { type: "reopen" },
    })),
    buttons: [],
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
  if (cursorRow && state.focused && back === 0 && state.processes[state.selected]?.up) {
    cursorRow[1] = { char: " ", color: ground, ground: colors.text, bold: false };
  }
  return grid;
}

function panesGrid(state: ScreenState): Cell[][] {
  const { columns } = state.size;
  const dim = (text: string) => ({ text, color: colors.dim });

  const processRows = state.processes.map(({ tabName, up }, index) => {
    const rowGround = index === state.selected ? colors.selectedRow : ground;
    const status = up
      ? cells([{ text: " UP ", color: colors.statusUp }], rowGround)
      : cells([{ text: " DOWN ", color: colors.statusDown }], rowGround);
    const label = cells([{ text: ` ${tabName}` }], rowGround);
    return [...fit(label, listWidth(state) - 2 - status.length, rowGround), ...status];
  });
  const processList = box(
    { title: "Tasks", focused: state.focused, width: listWidth(state) },
    Array.from({ length: outputHeight(state.size) }, (_, index) => processRows[index] ?? []),
    ground,
  );
  const output = outputBox(state, false);

  const help = box(
    { title: "Help", focused: false, width: columns },
    helpRows(state.size).map((items) =>
      cells(
        items.flatMap(({ key, does }, index) => [
          dim(index === 0 ? " <" : "  <"),
          { text: key, color: colors.key },
          dim(": "),
          { text: does, color: colors.text },
          dim(">"),
        ]),
      ),
    ),
    ground,
  );

  return [...processList.map((row, index) => [...row, ...(output[index] ?? [])]), ...help];
}

/**
 * The quit menu in the middle of the grid, over the rest of the screen in its dimmed colours, and
 * the cells of its entries. On a narrow screen an entry has its key and its name alone.
 */
function underQuitMenu(grid: Cell[][], selectedEntry: number, narrow: boolean) {
  const nameWidth = Math.max(...quitEntries.map(({ name }) => name.length)) + (narrow ? 0 : 4);
  const doesWidth = narrow ? 0 : Math.max(...quitEntries.map(({ does }) => does.length));
  const lines = quitEntries.map(({ key, name, does: fullDoes, action }, index) => {
    const does = narrow ? "" : fullDoes;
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
  return {
    cells: grid.map((row, rowIndex) =>
      row.map(
        (cell, column) =>
          menu[rowIndex - top]?.[column - left] ?? {
            ...cell,
            color: dimmed(cell.color),
            ground: dimmed(cell.ground),
          },
      ),
    ),
    // Inside the menu's border
    entries: { top: top + 1, from: left + 1, to: left + (menu[0]?.length ?? 0) - 1 },
  };
}

/** What the screen shows: every cell with its colours, as the real muxa draws them. */
export function frame(state: ScreenState): Frame {
  const { columns } = state.size;
  if (state.closed) return closedFrame(state.closed.leftRunning, state.size);
  const grid = state.zoomed ? zoomGrid(state) : panesGrid(state);
  if (state.quitMenuEntry !== undefined) {
    const menu = underQuitMenu(grid, state.quitMenuEntry, isNarrow(state.size));
    return {
      columns,
      ground: dimmed(ground),
      rows: menu.cells.map(rowOf),
      // A click beside the menu closes it, as `q` does
      clicks: grid.map((_, row) => ({
        row,
        from: 0,
        to: columns,
        action: { type: "close-quit-menu" },
      })),
      buttons: quitEntries.flatMap(({ name, does, action }, index) =>
        action
          ? [{ row: menu.entries.top + index, ...menu.entries, action, name: `${name}: ${does}` }]
          : [],
      ),
    };
  }
  const { width, height } = shownOutput(state);
  // Below the top border of the box, and in zoom below the tip line too
  const top = state.zoomed ? 2 : 1;
  const left = state.zoomed ? 1 : listWidth(state) + 1;
  // Under the panes and the top border of the help line's box
  const helpTop = height + 2 + 1;
  return {
    columns,
    ground,
    rows: grid.map(rowOf),
    clicks: state.zoomed
      ? []
      : state.processes.slice(0, height).map((_, index) => ({
          row: top + index,
          from: 1,
          to: listWidth(state) - 1,
          action: { type: "select", index },
        })),
    buttons: state.zoomed
      ? [{ row: 0, from: 0, to: columns, action: { type: "leave-zoom" }, name: "Leave zoom" }]
      : helpRows(state.size).flatMap((items, row) =>
          items.map(({ key, does, action, from, to }) => ({
            row: helpTop + row,
            // After the box's left border
            from: from + 1,
            to: to + 1,
            action,
            name: `${does} (${key})`,
          })),
        ),
    outputPane: { top, bottom: top + height, left, right: left + width },
  };
}
