/** The sizes a visitor chose, before the room the window has limits them. */
export type Sizes = {
  /** The side bar's width without its border, 0 when collapsed. */
  sideBar: number;
  /** The editor pane's share of the editor area's width; undefined is the share the styles give. */
  split: number | undefined;
  /** The height of the panel under its header. */
  panel: number;
};

export type Dimension = "sideBar" | "editor" | "panel";

export type Range = { now: number; min: number; max: number };

/** The size of each part in pixels, with the least and the most it can take now. */
export type Layout = Record<Dimension, Range>;

export type Handle = "side-bar" | "split" | "panel";

/** The width and the height of the window: the viewport's while the window covers the page. */
export type Room = { width: number; height: number };

export const defaultSizes: Sizes = { sideBar: 220, split: undefined, panel: 224 };

/** A viewport for a render that cannot measure one. */
export const unmeasuredRoom: Room = { width: 1280, height: 800 };

export const keyStep = 16;
export const bigKeyStep = 64;

const sideBarBorder = 1;
const editorBorder = 1;
const titleBarHeight = 35;
const panelHeaderHeight = 35;
const statusBarHeight = 22;
/** One row of the simulated screen. */
const rowHeight = 14;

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
  width - (sideBar > 0 ? sideBar + sideBarBorder : 0);

/**
 * Shares the room of the window among the parts: the side bar and the panel keep their pixels, the
 * split keeps its ratio, and the editor area takes the rest. A part gives way only where another
 * would fall under its minimum.
 */
export function layout(sizes: Sizes, { width, height }: Room): Layout {
  const maxSideBar = Math.max(width - sideBarBorder - minEditor - minPane, 0);
  const sideBar = Math.min(sizes.sideBar, maxSideBar);

  const editorArea = editorAreaWidth(width, sideBar);
  const maxEditor = Math.max(editorArea - minPane, minEditor);
  const editor = clamp(
    sizes.split === undefined ? defaultEditorWidth(editorArea) : sizes.split * editorArea,
    minEditor,
    maxEditor,
  );

  const panelRoom =
    height - titleBarHeight - panelHeaderHeight - statusBarHeight - minEditorAreaHeight;
  const maxPanel = Math.floor(panelRoom / rowHeight) * rowHeight;
  const panel = clamp(sizes.panel, minPanel, maxPanel);

  return {
    sideBar: { now: sideBar, min: 0, max: maxSideBar },
    editor: { now: editor, min: minEditor, max: maxEditor },
    panel: { now: panel, min: minPanel, max: Math.max(maxPanel, minPanel) },
  };
}

export const dimensionOf: Record<Handle, Dimension> = {
  "side-bar": "sideBar",
  split: "editor",
  panel: "panel",
};

/** The sizes with one part at `to` pixels, or at the nearest size the part can take. */
export function resized(sizes: Sizes, room: Room, dimension: Dimension, to: number): Sizes {
  const now = layout(sizes, room);
  const { min, max } = now[dimension];
  const value = clamp(to, min, max);
  switch (dimension) {
    case "sideBar": {
      if (value < collapseSideBarUnder) return { ...sizes, sideBar: 0 };
      return { ...sizes, sideBar: clamp(value, Math.min(minSideBar, max), max) };
    }
    case "editor":
      return { ...sizes, split: value / editorAreaWidth(room.width, now.sideBar.now) };
    case "panel":
      // Whole rows, so the simulated screen fills the panel to its last pixel.
      return { ...sizes, panel: clamp(Math.round(value / rowHeight) * rowHeight, min, max) };
  }
}

/** How far a handle's part grows when the pointer moves by (dx, dy). */
export function growth(handle: Handle, dx: number, dy: number): number {
  return handle === "panel" ? -dy : dx;
}

/** The sizes after a key moved a handle's part by `by` pixels. */
export function nudged(sizes: Sizes, room: Room, handle: Handle, by: number): Sizes {
  const dimension = dimensionOf[handle];
  const to = layout(sizes, room)[dimension].now + by;
  // A drag collapses the side bar halfway under its minimum, and a key's step never gets there.
  if (dimension === "sideBar" && to > 0 && to < minSideBar) {
    return resized(sizes, room, dimension, by < 0 ? 0 : minSideBar);
  }
  return resized(sizes, room, dimension, to);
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
  }
}
