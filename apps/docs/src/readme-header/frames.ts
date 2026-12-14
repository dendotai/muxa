// The frames of the README header: a prompt types a muxa command, then the muxa screen starts
// each tab. Each frame is the whole screen from its moment until the next frame's.
import type { Row } from "@/simulated-screen";

/** What the header shows: the command, each tab with the lines its program prints as it starts, and the lines the first tab prints later */
export type HeaderScript = {
  command: string;
  tabs: { name: string; lines: Row[] }[];
  laterLines: Row[];
};

export type Frame = {
  /** Seconds from the start of the loop */
  at: number;
  /** The characters of the command typed so far; null once muxa has taken the screen */
  typed: number | null;
  /** Whether the prompt's cursor shows */
  cursor: boolean;
  /** How many tabs the process list shows */
  tabs: number;
  selected: number | null;
  /** The rows of the Terminal pane, from its top */
  pane: Row[];
};

/** The rows of output the Terminal pane holds */
export const PANE_ROWS = 7;

const BLINK_OFF = 0.4;
const BLINK_ON = 0.7;
const TYPE_START = 0.8;
const KEY_GAP = 0.028;
const KEY_JITTER = 0.02;
/** Added before the word after `muxa` and before each flag */
const WORD_PAUSE = 0.11;
const ENTER_AFTER = 0.4;
const FIRST_TAB_AFTER = 0.35;
const TAB_GAP = 0.85;
const LINE_GAP = 0.07;
const FIRST_LINE_AFTER = 0.12;
const BACK_AFTER = 0.9;
const LATER_LINE_GAP = 0.25;
const HOLD = 0.8;
/** The time the frames fade out at the end of the loop */
export const FADE = 0.4;

/** The same uneven gaps on every build, so the header changes only when its input does */
function keyGaps(command: string): number[] {
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  return [...command].map((_, i) => {
    const pause = command[i] === " " && (command[i + 1] === "-" || i === "muxa".length);
    return KEY_GAP + (random() - 0.5) * KEY_JITTER + (pause ? WORD_PAUSE : 0);
  });
}

/** The frames of one loop, the time the fade starts, and the loop's length, in seconds */
export function headerFrames(script: HeaderScript): {
  frames: Frame[];
  fadeAt: number;
  loop: number;
} {
  const frames: Frame[] = [];
  const add = (at: number, frame: Omit<Frame, "at">) => {
    frames.push({ at, ...frame });
  };
  const prompt = { tabs: 0, selected: null, pane: [] };

  add(0, { ...prompt, typed: 0, cursor: true });
  add(BLINK_OFF, { ...prompt, typed: 0, cursor: false });
  add(BLINK_ON, { ...prompt, typed: 0, cursor: true });
  let at = TYPE_START;
  const gaps = keyGaps(script.command);
  gaps.forEach((gap, i) => {
    add(at, { ...prompt, typed: i + 1, cursor: true });
    at += gap;
  });

  at += ENTER_AFTER - (gaps.at(-1) ?? 0);
  add(at, { typed: null, cursor: false, tabs: 0, selected: null, pane: [] });
  at += FIRST_TAB_AFTER;
  const printed = (lines: Row[]) => lines.slice(-PANE_ROWS);
  for (const [i, tab] of script.tabs.entries()) {
    const start = at + i * TAB_GAP;
    const screen = { typed: null, cursor: false, tabs: i + 1, selected: i };
    add(start, { ...screen, pane: [] });
    for (let n = 0; n < tab.lines.length; n++)
      add(start + FIRST_LINE_AFTER + n * LINE_GAP, {
        ...screen,
        pane: printed(tab.lines.slice(0, n + 1)),
      });
  }

  at += (script.tabs.length - 1) * TAB_GAP + BACK_AFTER;
  const first = script.tabs[0]?.lines ?? [];
  const back = { typed: null, cursor: false, tabs: script.tabs.length, selected: 0 };
  add(at, { ...back, pane: printed(first) });
  script.laterLines.forEach((_, n) => {
    at += LATER_LINE_GAP;
    add(at, { ...back, pane: printed([...first, ...script.laterLines.slice(0, n + 1)]) });
  });

  const fadeAt = at + HOLD;
  return { frames, fadeAt, loop: fadeAt + FADE };
}
