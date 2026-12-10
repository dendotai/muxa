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
import {
  box,
  type Cell,
  cellsOf,
  colors,
  dimmed,
  fit,
  type Row,
  rowOf,
  rowText,
  wrap,
} from "./styled-text";

/**
 * A cell of an output. `y` counts the rows from the top row of the pane when it shows the end of
 * the output, so a row above that one is negative, as dekit counts; `x` counts the cells from the left.
 */
type CopyPosition = { y: number; x: number };

/** A cell of the output pane, counted from its top row and its left cell */
type PaneCell = { row: number; column: number };

/** Copy mode of a process, which holds its output as it was when copy mode began */
type CopyMode = {
  output: Row[];
  scrolledBack: number;
  /** Where the selection starts. The cursor is here until a selection has an end. */
  start: CopyPosition;
  /** Where the selection ends, once it is started; the cursor is here then */
  end?: CopyPosition;
};

/** `scrolledBack` counts the rows between the end of the output and the last row shown */
type RunProcess = SampleProcess & {
  up: boolean;
  output: Row[];
  scrolledBack: number;
  copy?: CopyMode;
};

export type ScreenState = {
  /** The place of the selected process in `processes` */
  selected: number;
  /** Whether keys reach the screen. The real muxa has the keyboard from its start; the page gets it with a click or a Tab. */
  focused: boolean;
  /** In the order of the command; two can have one tab name, so a process is known by its place */
  processes: RunProcess[];
  /** The pane that has the keys: the process list, or the output of the selected process. Zoom shows the output alone. */
  pane: "list" | "output";
  zoomed: boolean;
  /** Ctrl+A was pressed, so the next key is one of `leaderKeys` */
  prefixed: boolean;
  /** The cell of the output where the mouse button went down, and the cell a drag has reached since */
  pointer?: { down: PaneCell; dragged?: PaneCell };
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
  /** The cursor of copy mode moves one cell */
  | { type: "copy-move"; to: "up" | "down" | "left" | "right" }
  /** The mouse button goes down on this cell of the grid */
  | { type: "mouse-down"; row: number; column: number }
  /** The mouse moves to this cell of the grid with its button down, or rests on it for another 50 ms */
  | { type: "mouse-drag"; row: number; column: number }
  | {
      type:
        | "mouse-up"
        | "toggle-focus"
        | "focus-list"
        | "focus-output"
        | "enter-copy-mode"
        | "leave-copy-mode"
        | "start-selection"
        | "copy-selection"
        | "scroll-to-end"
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

type HelpItem = HelpKey & { from: number; to: number };

/**
 * The help line as rows of its items, each with the cells `from` up to `to` it takes inside the
 * box. The real one is one row, which every screen that is not narrow has room for; a narrow
 * screen starts a new row before an item that does not fit.
 */
function helpRows(state: ScreenState): HelpItem[][] {
  const { size } = state;
  const room = size.columns - 2;
  const rows: HelpItem[][] = [[]];
  for (const key of helpKeys(state)) {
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
const outputHeight = (state: ScreenState) => state.size.rows - (helpRows(state).length + 2) - 2;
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
  pane: "list",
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

const copyOf = (state: ScreenState) => state.processes[state.selected]?.copy;

/**
 * The output of the selected process as its pane shows it, a longer line on several rows, and
 * where it stands; `goesOn` tells for each row whether its line goes on in the next. In copy mode
 * it is the output that copy mode holds, at the place copy mode scrolled it to.
 */
function shownOutput(state: ScreenState) {
  const { columns, rows: rowCount } = state.size;
  const width = state.zoomed ? columns - 2 : columns - listWidth(state) - 2;
  const height = state.zoomed ? rowCount - 1 - 2 : outputHeight(state);
  const process = state.processes[state.selected];
  const { output = [], scrolledBack = 0 } = process?.copy ?? process ?? {};
  const lines = output.map((line) => wrap(line, width));
  // The row below the last line is the one the process prints its next line on
  const rows = [...lines.flat(), []];
  const goesOn = [...lines.flatMap((line) => line.map((_, at) => at < line.length - 1)), false];
  const furthestBack = Math.max(0, rows.length - height);
  const back = Math.min(scrolledBack, furthestBack);
  const end = rows.length - back;
  const from = Math.max(0, end - height);
  return {
    width,
    height,
    furthestBack,
    back,
    rows: rows.slice(from, end),
    goesOn: goesOn.slice(from, end),
  };
}

/** The cells of the grid that show the output: rows `top` up to `bottom`, columns `left` up to `right` */
function outputPaneOf(state: ScreenState) {
  const { width, height } = shownOutput(state);
  // Below the top border of the box, and in zoom below the tip line too
  const top = state.zoomed ? 2 : 1;
  const left = state.zoomed ? 1 : listWidth(state) + 1;
  return { top, bottom: top + height, left, right: left + width };
}

function withCopy(state: ScreenState, change: Partial<CopyMode>): ScreenState {
  const copy = copyOf(state);
  return copy ? changed(state, state.selected, { copy: { ...copy, ...change } }) : state;
}

const positionAt = (state: ScreenState, { row, column }: PaneCell): CopyPosition => ({
  y: row - shownOutput(state).back,
  x: column,
});

const isBefore = (a: CopyPosition, b: CopyPosition) => a.y < b.y || (a.y === b.y && a.x < b.x);

/** The two ends of the selection in reading order; before a selection is started it is the cursor's cell */
function selectionOf({ start, end = start }: CopyMode): [CopyPosition, CopyPosition] {
  return isBefore(end, start) ? [end, start] : [start, end];
}

/** Copy mode of the selected process, from the output as it stands; the cursor starts on the bottom row of the pane. */
function beginCopy(state: ScreenState, start?: CopyPosition): ScreenState {
  const process = state.processes[state.selected];
  if (!process || process.copy) return state;
  const { back, height } = shownOutput(state);
  const copy = {
    output: process.output,
    scrolledBack: back,
    start: start ?? { y: height - 1, x: 0 },
  };
  return changed(state, state.selected, { copy });
}

/** The key for copy mode gives the output the keys and leaves zoom, as in the real muxa. */
function enterCopyMode(state: ScreenState): ScreenState {
  if (!state.processes[state.selected]) return state;
  if (copyOf(state) && state.pane === "output" && !state.zoomed && !state.prefixed) return state;
  const inOutput: ScreenState = { ...state, pane: "output", zoomed: false, prefixed: false };
  // The help line of copy mode can take another count of rows from the pane than the one before
  const entered = beginCopy(inOutput, { y: 0, x: 0 });
  return entered === inOutput
    ? inOutput
    : withCopy(entered, { start: { y: shownOutput(entered).height - 1, x: 0 } });
}

function leaveCopyMode(state: ScreenState): ScreenState {
  if (!copyOf(state)) return state;
  return { ...changed(state, state.selected, { copy: undefined }), pointer: undefined };
}

/** The cursor stops at the first row of the output, at the bottom row of the pane, and at the pane's sides. */
function moveCopyCursor(state: ScreenState, to: "up" | "down" | "left" | "right"): ScreenState {
  const copy = copyOf(state);
  if (!copy) return state;
  const { width, height, furthestBack } = shownOutput(state);
  const { y, x } = copy.end ?? copy.start;
  const moved = {
    up: { y: Math.max(-furthestBack, y - 1), x },
    down: { y: Math.min(height - 1, y + 1), x },
    left: { y, x: Math.max(0, x - 1) },
    right: { y, x: Math.min(width - 1, x + 1) },
  }[to];
  if (moved.y === y && moved.x === x) return state;
  return withCopy(state, copy.end ? { end: moved } : { start: moved });
}

/** The selection ends on the cell under the held pointer, also after the output scrolled under it. */
function followDrag(state: ScreenState): ScreenState {
  const dragged = state.pointer?.dragged;
  return dragged && copyOf(state) ? withCopy(state, { end: positionAt(state, dragged) }) : state;
}

/** The same state when the output is at that end already, so the page scrolls instead. */
function scroll(state: ScreenState, rows: number): ScreenState {
  if (state.closed || state.quitMenuEntry !== undefined) return state;
  const { back, furthestBack } = shownOutput(state);
  const scrolledBack = Math.min(furthestBack, Math.max(0, back + rows));
  if (scrolledBack === back) return state;
  if (copyOf(state)) return followDrag(withCopy(state, { scrolledBack }));
  return changed(state, state.selected, { scrolledBack });
}

/** The end of the output; in copy mode the cursor goes to the bottom row with it, in its column. */
function scrollToEnd(state: ScreenState): ScreenState {
  const copy = copyOf(state);
  if (!copy) return scroll(state, Number.NEGATIVE_INFINITY);
  const y = shownOutput(state).height - 1;
  const { end, start } = copy;
  if (copy.scrolledBack === 0 && (end ?? start).y === y) return state;
  const cursor = end ? { end: { ...end, y } } : { start: { ...start, y } };
  return followDrag(withCopy(state, { scrolledBack: 0, ...cursor }));
}

function mouseDown(state: ScreenState, row: number, column: number): ScreenState {
  if (state.closed || state.quitMenuEntry !== undefined) return state;
  const pane = outputPaneOf(state);
  if (row >= pane.top && row < pane.bottom && column >= pane.left && column < pane.right) {
    const down = { row: row - pane.top, column: column - pane.left };
    const inOutput: ScreenState = { ...state, pane: "output", pointer: { down } };
    // In copy mode a press puts the start of the selection there, and the selection so far is gone
    return withCopy(inOutput, { start: positionAt(inOutput, down), end: undefined });
  }
  // The box of the process list, its border included; the border of the output's box is neither pane
  const onList = !state.zoomed && column < listWidth(state) && row <= pane.bottom;
  if (onList && state.pane === "output") return { ...state, pane: "list", pointer: undefined };
  return state.pointer ? { ...state, pointer: undefined } : state;
}

/**
 * A drag from a cell of the output starts copy mode and selects from that cell to the one under
 * the pointer. A pointer outside the pane counts as on the nearest cell of the pane's edge, and
 * one on the top or the bottom row scrolls the output a row further under it.
 */
function mouseDrag(state: ScreenState, row: number, column: number): ScreenState {
  const { pointer } = state;
  if (!pointer) return state;
  const pane = outputPaneOf(state);
  const entered = beginCopy(state, positionAt(state, pointer.down));
  const copy = copyOf(entered);
  if (!copy) return state;
  const { width, height, back, furthestBack } = shownOutput(entered);
  const dragged = {
    row: Math.min(height - 1, Math.max(0, row - pane.top)),
    column: Math.min(width - 1, Math.max(0, column - pane.left)),
  };
  const scrolledBack =
    dragged.row === 0
      ? Math.min(furthestBack, back + 1)
      : dragged.row === height - 1
        ? Math.max(0, back - 1)
        : back;
  const end = { y: dragged.row - scrolledBack, x: dragged.column };
  const same =
    entered === state &&
    scrolledBack === back &&
    copy.end?.y === end.y &&
    copy.end.x === end.x &&
    pointer.dragged?.row === dragged.row &&
    pointer.dragged.column === dragged.column;
  if (same) return state;
  return withCopy({ ...entered, pointer: { ...pointer, dragged } }, { scrolledBack, end });
}

/**
 * The text of the selection, which copy puts on the clipboard, or undefined before a selection is
 * started. As in the real muxa, it holds only the rows the pane shows, a row ends where its text
 * ends, and a line that goes on in the next row has no line break there.
 */
export function selectedText(state: ScreenState): string | undefined {
  const copy = copyOf(state);
  if (!copy?.end) return undefined;
  const [low, high] = selectionOf(copy);
  const { width, height, back, rows, goesOn } = shownOutput(state);
  let text = "";
  for (let y = low.y; y <= high.y; y++) {
    const row = y + back;
    if (row < 0 || row >= height) continue;
    const from = y === low.y ? low.x : 0;
    const to = y === high.y ? high.x + 1 : width;
    text += [...rowText(rows[row] ?? [])].slice(from, to).join("");
    if (y < high.y && !goesOn[row]) text += "\n";
  }
  return text;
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
  const processes = state.processes.map((process) => ({
    ...process,
    scrolledBack: 0,
    copy: undefined,
  }));
  return { ...state, closed: undefined, pane: "list", processes };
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
      return { ...state, selected: neighbour(state, 1), prefixed: false };
    case "select-previous":
      return { ...state, selected: neighbour(state, -1), prefixed: false };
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
    case "scroll-to-end":
      return scrollToEnd(state);
    case "zoom":
      return { ...state, zoomed: true, pane: "output", prefixed: false };
    case "prefix":
      return { ...state, prefixed: true };
    case "clear-prefix":
      return { ...state, prefixed: false };
    // The real muxa gives the keys to the process list when it leaves zoom
    case "leave-zoom":
    case "focus-list":
      return { ...state, zoomed: false, pane: "list", prefixed: false };
    case "focus-output":
      return { ...state, zoomed: false, pane: "output", prefixed: false };
    case "toggle-focus":
      return {
        ...state,
        zoomed: false,
        pane: state.zoomed || state.pane === "output" ? "list" : "output",
        prefixed: false,
      };
    case "enter-copy-mode":
      return enterCopyMode(state);
    case "leave-copy-mode":
    // The component reads `selectedText` before it sends this
    case "copy-selection":
      return leaveCopyMode(state);
    case "copy-move":
      return moveCopyCursor(state, action.to);
    case "start-selection": {
      const copy = copyOf(state);
      return copy && !copy.end ? withCopy(state, { end: copy.start }) : state;
    }
    case "mouse-down":
      return mouseDown(state, action.row, action.column);
    case "mouse-drag":
      return mouseDrag(state, action.row, action.column);
    case "mouse-up":
      return state.pointer ? { ...state, pointer: undefined } : state;
    case "open-quit-menu":
      return { ...state, quitMenuEntry: 0, prefixed: false };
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
        prefixed: false,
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
      return { ...state, focused: false, prefixed: false, pointer: undefined };
  }
}

type Key = { key: string; alsoKey?: string; action: ScreenAction };
/** A key that the help line names, as `<key: does>`; `name` is what its button is called where `does` tells too little */
type HelpKey = Key & { does: string; name?: string };

// The help line names a sequence of keys as the real muxa does: Ctrl+A and then Tab. `leaderKeys` takes its keys.
const toggleFocus: HelpKey = {
  key: "C-a Tab",
  does: "Toggle focus",
  action: { type: "toggle-focus" },
};
// Ctrl+A, which `keyAction` knows by the Control key
const prefix: HelpKey = { key: "C-a", does: "...", name: "More keys", action: { type: "prefix" } };

// The help line is built from these lists, so it names only keys that work. The texts and the order are the real muxa's.
// With the keys in the process list:
const listKeys: HelpKey[] = [
  toggleFocus,
  { key: "q", does: "Quit", action: { type: "open-quit-menu" } },
  { key: "j", alsoKey: "ArrowDown", does: "Next", action: { type: "select-next" } },
  { key: "k", alsoKey: "ArrowUp", does: "Prev", action: { type: "select-previous" } },
  { key: "s", does: "Start", action: { type: "start" } },
  { key: "x", does: "Stop", action: { type: "stop" } },
  { key: "r", does: "Restart", action: { type: "restart" } },
  { key: "z", does: "Zoom", action: { type: "zoom" } },
];

// With the keys in the output, where every other key goes to the process:
const outputKeys: HelpKey[] = [toggleFocus, prefix];

const copyModeKeys: HelpKey[] = [
  { key: "v", does: "Select end position", action: { type: "start-selection" } },
  { key: "c", does: "Copy selected text", action: { type: "copy-selection" } },
  { key: "Esc", alsoKey: "Escape", does: "Leave copy mode", action: { type: "leave-copy-mode" } },
  prefix,
];

// After Ctrl+A, in every pane and in zoom
const leaderKeys: HelpKey[] = [
  { key: "Tab", does: "Toggle focus", action: { type: "toggle-focus" } },
  { key: "j", does: "Next", action: { type: "select-next" } },
  { key: "k", does: "Prev", action: { type: "select-previous" } },
  { key: "h", does: "Focus task list", action: { type: "focus-list" } },
  { key: "l", does: "Focus terminal", action: { type: "focus-output" } },
  { key: "z", does: "Zoom", action: { type: "zoom" } },
  { key: "[", does: "Enter copy mode", action: { type: "enter-copy-mode" } },
  { key: "d", does: "Detach", action: { type: "detach" } },
  { key: "q", does: "Quit", action: { type: "open-quit-menu" } },
];

// The real help line names none of these. The scroll keys work in the process list and in copy mode.
const scrollKeys: Key[] = [
  { key: "PageUp", action: { type: "page-up" } },
  { key: "PageDown", action: { type: "page-down" } },
  { key: "End", action: { type: "scroll-to-end" } },
];
const unnamedListKeys: Key[] = [{ key: "v", action: { type: "enter-copy-mode" } }, ...scrollKeys];
const unnamedCopyModeKeys: Key[] = [
  { key: "h", alsoKey: "ArrowLeft", action: { type: "copy-move", to: "left" } },
  { key: "j", alsoKey: "ArrowDown", action: { type: "copy-move", to: "down" } },
  { key: "k", alsoKey: "ArrowUp", action: { type: "copy-move", to: "up" } },
  { key: "l", alsoKey: "ArrowRight", action: { type: "copy-move", to: "right" } },
  ...scrollKeys,
];

/** The keys the help line names now */
function helpKeys(state: ScreenState): HelpKey[] {
  if (state.prefixed) return leaderKeys;
  if (state.pane === "list") return listKeys;
  return copyOf(state) ? copyModeKeys : outputKeys;
}

// A modifier pressed on the way to the key after Ctrl+A is not that key
const modifierKeys = ["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"];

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
  if (state.closed) return !ctrl && key === "Enter" ? { type: "reopen" } : undefined;
  if (state.quitMenuEntry !== undefined) {
    if (ctrl) return undefined;
    if (key === "Enter") return quitEntries[state.quitMenuEntry]?.action;
    const entry = quitEntries.find((candidate) => candidate.key === key);
    return entry ? entry.action : actionOf(quitMenuKeys, key);
  }
  // A second Ctrl+A goes to the process in the real muxa
  if (ctrl) return key === "a" ? { type: state.prefixed ? "clear-prefix" : "prefix" } : undefined;
  if (state.prefixed) {
    if (modifierKeys.includes(key)) return undefined;
    return actionOf(leaderKeys, key) ?? { type: "clear-prefix" };
  }
  if (state.pane === "list" && !state.zoomed) {
    return actionOf([...listKeys, ...unnamedListKeys], key);
  }
  if (copyOf(state)) return actionOf([...copyModeKeys, ...unnamedCopyModeKeys], key);
  // With the keys in the output, every other key goes to the process in the real muxa, and the
  // page types into none. Escape is the page's own way out of zoom, for a visitor who cannot
  // read "C-a Tab".
  return state.zoomed && key === "Escape" ? { type: "leave-zoom" } : undefined;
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

/** The rows of the output pane in copy mode: the selected cells in their colours, whole rows between its ends, and the badge at the top right. */
function copyModeRows(lines: Cell[][], copy: CopyMode, back: number): Cell[][] {
  const [low, high] = selectionOf(copy);
  const badge = cellsOf(
    [{ text: back > 0 ? ` COPY -${back} ` : " COPY ", color: colors.selectedText }],
    colors.badge,
  );
  return lines.map((line, row) => {
    const selected = line.map((cell, x): Cell => {
      const at = { y: row - back, x };
      return isBefore(at, low) || isBefore(high, at)
        ? cell
        : { char: cell.char, color: colors.selectedText, ground: colors.selection, bold: false };
    });
    return row === 0
      ? [...selected.slice(0, Math.max(0, line.length - badge.length)), ...badge].slice(
          0,
          line.length,
        )
      : selected;
  });
}

/**
 * The box of the output. While the output has the keys its cursor shows, as a block: in copy mode
 * on the cell where the selection ends, and else where the process has it, on the row of its next line.
 */
function outputBox(state: ScreenState): Cell[][] {
  const { width, height, rows, back } = shownOutput(state);
  const process = state.processes[state.selected];
  const focused = state.focused && (state.zoomed || state.pane === "output");
  const lines = Array.from({ length: height }, (_, index) =>
    fit(cells(rows[index] ?? []), width, ground),
  );
  const copy = process?.copy;
  const shown = copy ? copyModeRows(lines, copy, back) : lines;
  const { y, x } = copy ? (copy.end ?? copy.start) : { y: rows.length - 1, x: 0 };
  const cursor = copy ? { row: y + back, column: x } : { row: y, column: x };
  const withCursor = focused && (copy || (back === 0 && process?.up));
  return box(
    { title: "Terminal", focused, width: width + 2 },
    shown.map((line, row) =>
      line.map(
        (cell, column): Cell =>
          withCursor && row === cursor.row && column === cursor.column
            ? { ...cell, color: ground, ground: colors.text, bold: false }
            : cell,
      ),
    ),
    ground,
  );
}

function zoomGrid(state: ScreenState): Cell[][] {
  const tip = cells(
    [{ text: " To exit zoom mode press " }, { text: "C-a Tab", color: colors.key }],
    colors.selectedRow,
  );
  return [fit(tip, state.size.columns, colors.selectedRow), ...outputBox(state)];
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
    { title: "Tasks", focused: state.focused && state.pane === "list", width: listWidth(state) },
    Array.from({ length: outputHeight(state) }, (_, index) => processRows[index] ?? []),
    ground,
  );
  const output = outputBox(state);

  const help = box(
    { title: "Help", focused: false, width: columns },
    helpRows(state).map((items) =>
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
  const outputPane = outputPaneOf(state);
  const { top } = outputPane;
  const height = outputPane.bottom - top;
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
      : helpRows(state).flatMap((items, row) =>
          items.flatMap(({ key, does, name = does, action, from, to }) => {
            // After the box's left border, and as far as the item shows: the right border cuts a
            // line that is longer than the box, as the real muxa does
            const cells = { from: from + 1, to: Math.min(to + 1, columns - 1) };
            if (cells.from >= cells.to) return [];
            return [{ row: helpTop + row, ...cells, action, name: `${name} (${key})` }];
          }),
        ),
    outputPane,
  };
}
