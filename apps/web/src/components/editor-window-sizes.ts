/** The sizes a visitor chose, before the room the window has limits them. */
export type Sizes = {
  /** The side bar's width without its border, 0 when collapsed. */
  sideBar: number;
  /** The editor pane's share of the editor area's width; undefined is the share the styles give. */
  split: number | undefined;
  /** The height of the panel under its header. */
  panel: number;
  /** The window's width with its border; undefined is the whole column. */
  width: number | undefined;
  /** The window's height with its border. */
  height: number;
};

export type Dimension = "sideBar" | "editor" | "panel" | "width" | "height";

export type Range = { now: number; min: number; max: number };

/** The size of each part in pixels, with the least and the most it can take now. */
export type Layout = Record<Dimension, Range>;

export type Handle = "side-bar" | "split" | "panel" | "left" | "right" | "bottom";

export const defaultSizes: Sizes = {
  sideBar: 220,
  split: undefined,
  panel: 224,
  width: undefined,
  height: 556,
};

/** The column of a page as wide as the page gets, for a render that cannot measure it. */
export const widestColumn = 1200;

export const keyStep = 16;
export const bigKeyStep = 64;

const windowBorder = 1;
const sideBarBorder = 1;
const editorBorder = 1;
const titleBarHeight = 35;
const panelHeaderHeight = 35;
const statusBarHeight = 22;
/** One row of the simulated screen. */
const rowHeight = 14;

const minWindowWidth = 480;
const minWindowHeight = 360;
const maxWindowHeight = 900;
const minSideBar = 120;
/** A side bar dragged narrower than this collapses. */
const collapseSideBarUnder = minSideBar / 2;
const minPane = 160;
const minEditor = minPane + editorBorder;
/** The tabs, the line under them and a few lines of text. */
const minEditorAreaHeight = 120;
/** The smallest grid the simulated screen draws whole. */
const minPanel = 8 * rowHeight;

/** The editor pane's flex base size and grow factor in the styles, and the preview pane's. */
const editorFlex = { base: 300, grow: 1.15 };
const previewFlex = { base: 260, grow: 1 };

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

/** The editor pane's width, with its border, that the styles give it in an editor area this wide. */
function defaultEditorWidth(editorArea: number): number {
  const free = editorArea - editorBorder - editorFlex.base - previewFlex.base;
  const share =
    free >= 0
      ? editorFlex.grow / (editorFlex.grow + previewFlex.grow)
      : editorFlex.base / (editorFlex.base + previewFlex.base);
  return editorBorder + editorFlex.base + free * share;
}

const editorAreaWidth = (width: number, sideBar: number) =>
  width - 2 * windowBorder - (sideBar > 0 ? sideBar + sideBarBorder : 0);

/**
 * Shares the room of a column among the parts: the side bar and the panel keep their pixels, the
 * split keeps its ratio, and the editor area takes the rest. A part gives way only where another
 * would fall under its minimum.
 */
export function layout(sizes: Sizes, column: number): Layout {
  const wanted = Math.min(sizes.width ?? column, column);
  // An even gap in all, so the window's edges sit on whole pixels when it is centred.
  const width = column - 2 * Math.floor((column - wanted) / 2);
  const height = clamp(sizes.height, minWindowHeight, maxWindowHeight);

  const maxSideBar = Math.max(width - 2 * windowBorder - sideBarBorder - minEditor - minPane, 0);
  const sideBar = Math.min(sizes.sideBar, maxSideBar);

  const editorArea = editorAreaWidth(width, sideBar);
  const maxEditor = Math.max(editorArea - minPane, minEditor);
  const editor = clamp(
    sizes.split === undefined ? defaultEditorWidth(editorArea) : sizes.split * editorArea,
    minEditor,
    maxEditor,
  );

  const panelRoom =
    height -
    2 * windowBorder -
    titleBarHeight -
    panelHeaderHeight -
    statusBarHeight -
    minEditorAreaHeight;
  const maxPanel = Math.floor(panelRoom / rowHeight) * rowHeight;
  const panel = clamp(sizes.panel, minPanel, maxPanel);

  return {
    width: { now: width, min: Math.min(minWindowWidth, column), max: column },
    height: { now: height, min: minWindowHeight, max: maxWindowHeight },
    sideBar: { now: sideBar, min: 0, max: maxSideBar },
    editor: { now: editor, min: minEditor, max: maxEditor },
    panel: { now: panel, min: minPanel, max: maxPanel },
  };
}

export const dimensionOf: Record<Handle, Dimension> = {
  "side-bar": "sideBar",
  split: "editor",
  panel: "panel",
  left: "width",
  right: "width",
  bottom: "height",
};

/** The sizes with one part at `to` pixels, or at the nearest size the part can take. */
export function resized(sizes: Sizes, column: number, dimension: Dimension, to: number): Sizes {
  const now = layout(sizes, column);
  const { min, max } = now[dimension];
  const value = clamp(to, min, max);
  switch (dimension) {
    case "sideBar": {
      if (value < collapseSideBarUnder) return { ...sizes, sideBar: 0 };
      return { ...sizes, sideBar: clamp(value, Math.min(minSideBar, max), max) };
    }
    case "editor":
      return { ...sizes, split: value / editorAreaWidth(now.width.now, now.sideBar.now) };
    case "panel":
      // Whole rows, so the simulated screen fills the panel to its last pixel.
      return { ...sizes, panel: clamp(Math.round(value / rowHeight) * rowHeight, min, max) };
    case "width":
      // At the column's width the window follows the column again.
      return { ...sizes, width: value >= column ? undefined : value };
    case "height":
      return { ...sizes, height: value };
  }
}

/**
 * How far a handle's part grows when the pointer moves by (dx, dy). The window stays centred, so
 * a side edge moves the other edge as far the other way.
 */
export function growth(handle: Handle, dx: number, dy: number): number {
  switch (handle) {
    case "side-bar":
    case "split":
      return dx;
    case "panel":
      return -dy;
    case "left":
      return -2 * dx;
    case "right":
      return 2 * dx;
    case "bottom":
      return dy;
  }
}

/** The sizes after a key moved a handle's part by `by` pixels. */
export function nudged(sizes: Sizes, column: number, handle: Handle, by: number): Sizes {
  const dimension = dimensionOf[handle];
  const to = layout(sizes, column)[dimension].now + by;
  // A drag collapses the side bar halfway under its minimum, and a key's step never gets there.
  if (dimension === "sideBar" && to > 0 && to < minSideBar) {
    return resized(sizes, column, dimension, by < 0 ? 0 : minSideBar);
  }
  return resized(sizes, column, dimension, to);
}

/** The sizes with one handle's part back at its default. */
export function reset(sizes: Sizes, handle: Handle): Sizes {
  switch (dimensionOf[handle]) {
    case "sideBar":
      return { ...sizes, sideBar: defaultSizes.sideBar };
    case "editor":
      return { ...sizes, split: defaultSizes.split };
    case "panel":
      return { ...sizes, panel: defaultSizes.panel };
    case "width":
      return { ...sizes, width: defaultSizes.width };
    case "height":
      return { ...sizes, height: defaultSizes.height };
  }
}
