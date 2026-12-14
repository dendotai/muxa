// Draws the README header's frames as one SVG that loops with CSS animations, as GitHub and npm
// show it: an image runs no script, loads no file, and follows the reader's colour scheme.
import type { WordKind } from "@/command-explainer/explain";
import { colors, helpKeys, initialScreen, type Row, rowSlice } from "@/simulated-screen";
import { FADE, type HeaderFrame, type HeaderScript, headerFrames, PANE_ROWS } from "./frames";

type ScreenColor = keyof typeof colors;

// The light theme's colours of the muxa screen are GitHub's light ones, as the dark ones are GitHub's dark ones
const lightScreen: Record<ScreenColor, string> = {
  ground: "#ffffff",
  text: "#1f2328",
  dim: "#59636e",
  border: "#d1d9e0",
  focusedBorder: "#0969da",
  title: "#59636e",
  focusedTitle: "#1f2328",
  selectedRow: "#dde3ea",
  statusUp: "#1a7f37",
  statusDown: "#59636e",
  failed: "#d1242f",
  key: "#9a6700",
  link: "#0969da",
  menuGround: "#f6f8fa",
  selectedText: "#1f2328",
  selection: "#54aeff",
  badge: "#9a6700",
};

// The window of the docs' simulated screen (`styles/simulated-screen.css`) and the word colours of the command explainer (`styles/command-explainer.css`)
const themes = {
  dark: {
    ...colors,
    chrome: "#0d1117",
    windowBorder: "#30363d",
    dots: "#3d444d",
    shadow: "0.45",
    program: "#bc8cff",
    flag: "#79c0ff",
    package: "#ffa657",
    run: "#7ee787",
    "tab-name": colors.focusedTitle,
  },
  light: {
    ...lightScreen,
    chrome: "#f6f8fa",
    windowBorder: "#d1d9e0",
    dots: "#d1d9e0",
    shadow: "0.18",
    program: "#7c3aed",
    flag: "#2563eb",
    package: "#c2410c",
    run: "#15803d",
    "tab-name": lightScreen.focusedTitle,
  },
};
type ThemeColor = keyof typeof themes.dark;

const colorNames = new Map<string, ScreenColor>(
  Object.entries(colors).map(([name, hex]) => [hex, name as ScreenColor]),
);
function colorName(hex: string | undefined): ScreenColor {
  if (hex === undefined) return "text";
  const name = colorNames.get(hex);
  if (!name) throw new Error(`the header has no light colour for ${hex}`);
  return name;
}

/** The width and height of a character cell, for 12px Geist Mono, whose advance is 0.6 em */
const CELL = { width: 7.2, height: 15 };
const FONT_SIZE = 12;
const FONT = `"Geist Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
/** The muxa screen: its size in cells, and the width of the process list */
const COLUMNS = 74;
const ROWS = 12;
const TASKS_WIDTH = 18;
const TITLE_BAR = 32;
const PADDING = { x: 10, y: 8 };
/** Room around the window for its shadow */
const MARGIN = { x: 24, top: 8, bottom: 32 };
const PROMPT = "shop $ ";

/** A 1px line on whole pixels, so it stays sharp */
const crisp = (value: number) => Math.round(value) + 0.5;
const escapeXml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** One element of the picture, and the frames it shows in */
type Part = { markup: string; shows: (frame: HeaderFrame) => boolean };

export type HeaderWord = { typed: string; start: number; kind: WordKind };

/** The header as SVG markup: the frames of `script`, with each word of its command coloured by kind, in the Geist Mono font given as a base64 WOFF2 file */
export function headerSvg(script: HeaderScript, words: HeaderWord[], fontBase64: string): string {
  const { frames, fadeAt, loop } = headerFrames(script);
  const width = COLUMNS * CELL.width + PADDING.x * 2;
  const height = TITLE_BAR + PADDING.y * 2 + ROWS * CELL.height;
  const left = MARGIN.x;
  const top = MARGIN.top;
  const screenLeft = left + PADDING.x;
  const screenTop = top + TITLE_BAR + PADDING.y;
  const x = (column: number) => +(screenLeft + column * CELL.width).toFixed(2);
  const baseline = (row: number) =>
    +(screenTop + row * CELL.height + CELL.height * 0.75).toFixed(2);

  const text = (row: Row, column: number, line: number) => {
    let at = column;
    return row
      .map((span) => {
        const markup = `<text x="${x(at)}" y="${baseline(line)}" class="c-${colorName(span.color)}"${span.bold ? ' font-weight="700"' : ""}>${escapeXml(span.text)}</text>`;
        at += [...span.text].length;
        return markup;
      })
      .join("");
  };

  // The window: its title bar first, so the border runs over the bar's edge
  const window = [
    `<rect x="${left + 0.5}" y="${top + 0.5}" width="${width - 1}" height="${height - 1}" rx="12" class="f-ground" filter="url(#shadow)"/>`,
    `<path d="M${left + 0.5} ${top + TITLE_BAR}V${top + 12.5}a12 12 0 0 1 12 -12H${left + width - 12.5}a12 12 0 0 1 12 12V${top + TITLE_BAR}Z" class="f-chrome"/>`,
    `<path d="M${left} ${top + TITLE_BAR + 0.5}H${left + width}" class="s-windowBorder"/>`,
    `<rect x="${left + 0.5}" y="${top + 0.5}" width="${width - 1}" height="${height - 1}" rx="12" fill="none" class="s-windowBorder"/>`,
    ...[0, 1, 2].map(
      (dot) =>
        `<circle cx="${left + 17 + dot * 18}" cy="${top + TITLE_BAR / 2}" r="5" class="f-dots"/>`,
    ),
    `<text x="${left + width / 2}" y="${top + TITLE_BAR / 2 + 4}" text-anchor="middle" class="c-dim">shop: muxa</text>`,
  ].join("");

  const parts: Part[] = [];
  const typing = (frame: HeaderFrame) => frame.typed !== null;

  // The prompt, each character of the command in its word's colour, and the cursor on each cell
  parts.push({
    markup: text(
      [
        { text: "shop", color: colors.statusUp },
        { text: " $", color: colors.dim },
      ],
      0,
      0,
    ),
    shows: typing,
  });
  const kindAt = (index: number) =>
    words.find((word) => index >= word.start && index < word.start + word.typed.length)?.kind;
  for (const [i, char] of [...script.command].entries()) {
    const kind = kindAt(i);
    parts.push({
      markup: `<text x="${x(PROMPT.length + i)}" y="${baseline(0)}" class="c-${kind ?? "text"}">${escapeXml(char)}</text>`,
      shows: (frame) => frame.typed !== null && frame.typed > i,
    });
  }
  for (let column = 0; column <= script.command.length; column++)
    parts.push({
      markup: `<rect x="${x(PROMPT.length + column)}" y="${screenTop + 2}" width="${CELL.width}" height="${CELL.height - 3}" class="f-dim"/>`,
      shows: (frame) => frame.cursor && frame.typed === column,
    });

  // The muxa screen: its three boxes, as dekit draws them, with the Tasks box focused
  const box = (
    column: number,
    row: number,
    columns: number,
    rows: number,
    title: string,
    focused: boolean,
  ) => {
    const boxLeft = crisp(x(column) + CELL.width / 2);
    const boxTop = crisp(screenTop + row * CELL.height + CELL.height / 2);
    const boxRight = crisp(x(column + columns) - CELL.width / 2);
    const boxBottom = crisp(screenTop + (row + rows) * CELL.height - CELL.height / 2);
    return (
      `<rect x="${boxLeft}" y="${boxTop}" width="${boxRight - boxLeft}" height="${boxBottom - boxTop}" fill="none" class="s-${focused ? "focusedBorder" : "border"}"/>` +
      `<rect x="${x(column + 1)}" y="${boxTop - CELL.height / 2}" width="${(title.length + 2) * CELL.width}" height="${CELL.height}" class="f-ground"/>` +
      text(
        [
          {
            text: ` ${title} `,
            color: focused ? colors.focusedTitle : colors.title,
            bold: focused,
          },
        ],
        column + 1,
        row,
      )
    );
  };
  // The help line of the process list, as the real muxa draws it, cut at the box's edge as it is
  const help = rowSlice(
    helpKeys(initialScreen).flatMap(({ key, does }, index) => [
      { text: index === 0 ? " <" : "  <", color: colors.dim },
      { text: key, color: colors.key },
      { text: ": ", color: colors.dim },
      { text: does },
      { text: ">", color: colors.dim },
    ]),
    0,
    COLUMNS - 2,
  );
  parts.push({
    markup:
      box(0, 0, TASKS_WIDTH, 9, "Tasks", true) +
      box(TASKS_WIDTH, 0, COLUMNS - TASKS_WIDTH, 9, "Terminal", false) +
      box(0, 9, COLUMNS, 3, "Help", false) +
      text(help, 1, 10),
    shows: (frame) => !typing(frame),
  });
  for (const [i, process] of script.processes.entries()) {
    parts.push({
      markup: `<rect x="${x(1)}" y="${screenTop + (i + 1) * CELL.height}" width="${(TASKS_WIDTH - 2) * CELL.width}" height="${CELL.height}" class="f-selectedRow"/>`,
      shows: (frame) => frame.selected === i,
    });
    parts.push({
      markup:
        text([{ text: process.tabName }], 2, i + 1) +
        text([{ text: "UP", color: colors.statusUp }], TASKS_WIDTH - 4, i + 1),
      shows: (frame) => !typing(frame) && frame.processes > i,
    });
  }
  // Each row of the Terminal pane with each text it holds; a scroll moves a text to another row
  const rowKey = (row: Row) => JSON.stringify(row);
  for (let line = 0; line < PANE_ROWS; line++) {
    const seen = new Map<string, Row>();
    for (const frame of frames) {
      const row = frame.pane[line];
      if (row?.length) seen.set(rowKey(row), row);
    }
    for (const [key, row] of seen)
      parts.push({
        markup: text(row, TASKS_WIDTH + 1, line + 1),
        shows: (frame) => {
          const shown = frame.pane[line];
          return shown !== undefined && rowKey(shown) === key;
        },
      });
  }

  // Each part becomes visible over the frames it shows in; the CSS for one set of frames is shared
  const percent = (seconds: number) => +((seconds / loop) * 100).toFixed(3);
  const keyframes = new Map<string, string>();
  const animated = parts.map((part) => {
    const steps: string[] = [];
    let last: boolean | undefined;
    for (const frame of frames) {
      const shows = part.shows(frame);
      if (shows === last) continue;
      const at = percent(frame.at);
      if (last !== undefined)
        steps.push(`${+(at - 0.01).toFixed(3)}%{visibility:${last ? "visible" : "hidden"}}`);
      steps.push(`${at}%{visibility:${shows ? "visible" : "hidden"}}`);
      last = shows;
    }
    steps.push(`100%{visibility:${last ? "visible" : "hidden"}}`);
    const body = steps.join("");
    let name = keyframes.get(body);
    if (!name) {
      name = `v${keyframes.size}`;
      keyframes.set(body, name);
    }
    return `<g class="${name}">${part.markup}</g>`;
  });

  const themeVariables = (theme: Record<ThemeColor, string>) =>
    Object.entries(theme)
      .map(([name, value]) => `--${name}:${value}`)
      .join(";");
  const colorClasses = (Object.keys(themes.dark) as ThemeColor[])
    .filter((name) => name !== "shadow")
    .map((name) => `.c-${name},.f-${name}{fill:var(--${name})}.s-${name}{stroke:var(--${name})}`)
    .join("");
  const names = [...keyframes.values(), "fade"].map((name) => `.${name}`).join(",");
  const style = [
    `@font-face{font-family:"Geist Mono";font-weight:100 900;src:url(data:font/woff2;base64,${fontBase64}) format("woff2")}`,
    `svg{${themeVariables(themes.light)}}`,
    `@media (prefers-color-scheme:dark){svg{${themeVariables(themes.dark)}}}`,
    colorClasses,
    `text{font-family:${FONT};font-size:${FONT_SIZE}px;white-space:pre}`,
    `${names}{animation-duration:${+loop.toFixed(3)}s;animation-iteration-count:infinite;animation-timing-function:linear}`,
    `@keyframes fade{0%,${percent(fadeAt)}%{opacity:1}100%{opacity:0}}.fade{animation-name:fade}`,
    ...[...keyframes].map(
      ([body, name]) => `@keyframes ${name}{${body}}.${name}{animation-name:${name}}`,
    ),
    // A reader who asked for less motion sees the last frame, before the fade
    `@media (prefers-reduced-motion:reduce){${names}{animation-delay:-${+(fadeAt - FADE / 2).toFixed(3)}s;animation-play-state:paused}}`,
  ].join("");

  const svgWidth = Math.ceil(width + MARGIN.x * 2);
  const svgHeight = Math.ceil(height + MARGIN.top + MARGIN.bottom);
  const label = `A terminal runs ${script.command}, and muxa shows the processes ${script.processes.map((process) => process.tabName).join(", ")}`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${svgWidth} ${svgHeight}" role="img" aria-label="${escapeXml(label)}">`,
    `<style>${style}</style>`,
    `<defs><filter id="shadow" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="#000" flood-opacity="0.08"/><feDropShadow dx="0" dy="10" stdDeviation="9" flood-color="#000" style="flood-opacity:var(--shadow)"/></filter></defs>`,
    window,
    `<g class="fade">${animated.join("")}</g>`,
    "</svg>",
  ].join("");
}
