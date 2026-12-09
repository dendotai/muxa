import { databaseLine, startLines, stopLines, type TabName, tabNames } from "./sample-project";
import { colors, type Row, type Span } from "./styled-text";

export type ScreenState = {
  selected: TabName;
  /** Whether keys reach the screen. The real muxa has the keyboard from its start; the page gets it with a click or a Tab. */
  focused: boolean;
  processes: Record<TabName, { up: boolean; output: Row[] }>;
};

export type ScreenAction =
  | { type: "select"; tabName: TabName }
  | { type: "select-next" | "select-previous" | "start" | "stop" | "restart" | "focus" | "blur" };

const outputRowCount = 10;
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

type Pane = { title: Span; border: string };

export type Frame = {
  ground: string;
  topLine: { ground: string; row: Row };
  processList: Pane & { rows: { tabName: TabName; ground?: string; label: Span; status: Span }[] };
  output: Pane & { rows: Row[] };
  help: Pane & { row: Row };
};

function pane(title: string, focused: boolean): Pane {
  return focused
    ? {
        title: { text: ` ${title} `, color: colors.focusedTitle, bold: true },
        border: colors.focusedBorder,
      }
    : { title: { text: ` ${title} `, color: colors.title }, border: colors.border };
}

/** What the screen shows: every text with its colours, as the real muxa draws them. */
export function frame(state: ScreenState, processListTitle: string): Frame {
  const lines = state.processes[state.selected].output.slice(-outputRowCount);
  const dim = (text: string): Span => ({ text, color: colors.dim });
  return {
    ground: colors.ground,
    topLine: {
      ground: colors.topLineGround,
      row: [
        { text: " ≡ ", color: colors.menuIcon, ground: colors.menuIconGround, bold: true },
        { text: ` ${processListTitle} `, color: colors.projectName, bold: true },
      ],
    },
    processList: {
      ...pane("Tasks", state.focused),
      rows: tabNames.map((tabName) => {
        const { up } = state.processes[tabName];
        return {
          tabName,
          ground: tabName === state.selected ? colors.selectedRow : undefined,
          label: { text: ` ${tabName}`, color: colors.text },
          status: up
            ? { text: " UP ", color: colors.statusUp }
            : { text: " DOWN ", color: colors.statusDown },
        };
      }),
    },
    output: {
      ...pane("Terminal", false),
      rows: [...lines, ...Array.from({ length: outputRowCount - lines.length }, (): Row => [])],
    },
    help: {
      ...pane("Help", false),
      row: keys.flatMap(({ key, does }, index) => [
        dim(index === 0 ? " <" : "  <"),
        { text: key, color: colors.key },
        dim(": "),
        { text: does, color: colors.text },
        dim(">"),
      ]),
    },
  };
}

/** A row as plain text, for a reader of the screen and for tests. */
export function rowText(row: Row): string {
  return row.map((span) => span.text).join("");
}
