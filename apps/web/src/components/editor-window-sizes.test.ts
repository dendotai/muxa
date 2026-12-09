import { describe, expect, it } from "vitest";
import {
  defaultSizes,
  growth,
  layout,
  nudged,
  reset,
  resized,
  type Sizes,
} from "./editor-window-sizes";

const column = 1155;

const now = (sizes: Sizes, columnWidth = column) => {
  const { width, height, sideBar, editor, panel } = layout(sizes, columnWidth);
  return {
    width: width.now,
    height: height.now,
    sideBar: sideBar.now,
    editor: editor.now,
    panel: panel.now,
  };
};

describe("the default sizes", () => {
  it("are the sizes the styles give the window in a 1155 pixel column", () => {
    const sizes = now(defaultSizes);
    expect(sizes).toMatchObject({ width: 1155, height: 556, sideBar: 220, panel: 224 });
    expect(sizes.editor).toBeCloseTo(499.44, 2);
  });
});

describe("a drag past a limit", () => {
  it("stops the side bar where the editor and the preview are at their minimum", () => {
    const sizes = resized(defaultSizes, column, "sideBar", 5000);
    expect(now(sizes)).toMatchObject({ sideBar: 1155 - 2 - 1 - 161 - 160, editor: 161 });
  });

  it("collapses the side bar under half its minimum and holds the minimum above it", () => {
    expect(resized(defaultSizes, column, "sideBar", 59).sideBar).toBe(0);
    expect(resized(defaultSizes, column, "sideBar", 60).sideBar).toBe(120);
    expect(resized(defaultSizes, column, "sideBar", -40).sideBar).toBe(0);
  });

  it("brings a collapsed side bar back", () => {
    const collapsed = resized(defaultSizes, column, "sideBar", 0);
    expect(now(collapsed).sideBar).toBe(0);
    expect(resized(collapsed, column, "sideBar", 90).sideBar).toBe(120);
  });

  it("keeps the editor and the preview at 160 pixels", () => {
    expect(now(resized(defaultSizes, column, "editor", 10)).editor).toBe(161);
    expect(now(resized(defaultSizes, column, "editor", 5000)).editor).toBe(932 - 160);
  });

  it("keeps the panel between 8 rows and the room the editor area leaves", () => {
    expect(now(resized(defaultSizes, column, "panel", 10)).panel).toBe(112);
    // 556 - 2 - 35 - 35 - 22 - 120 = 342, and 24 whole rows fit in it
    expect(now(resized(defaultSizes, column, "panel", 5000)).panel).toBe(336);
  });

  it("gives the panel whole rows", () => {
    expect(resized(defaultSizes, column, "panel", 240).panel).toBe(238);
  });

  it("keeps the window between 480 pixels and the column, and between 360 and 900 pixels", () => {
    expect(now(resized(defaultSizes, column, "width", 100)).width).toBe(481);
    expect(resized(defaultSizes, column, "width", 5000).width).toBeUndefined();
    expect(resized(defaultSizes, column, "height", 100).height).toBe(360);
    expect(resized(defaultSizes, column, "height", 5000).height).toBe(900);
  });
});

describe("a resize of the window", () => {
  const chosen = resized(
    resized(resized(defaultSizes, column, "sideBar", 260), column, "editor", 300),
    column,
    "panel",
    280,
  );

  it("keeps the side bar's width, the split's ratio and the panel's height", () => {
    const before = now(chosen);
    const after = now(resized(chosen, column, "width", 801));
    expect(after).toMatchObject({ width: 801, sideBar: 260, panel: 280 });
    expect(after.editor / (801 - 2 - 261)).toBeCloseTo(before.editor / (1155 - 2 - 261), 10);
  });

  it("does the same when the column gets narrower than the chosen width", () => {
    const narrowed = resized(chosen, column, "width", 1001);
    expect(now(narrowed, 720)).toMatchObject({ width: 720, sideBar: 260, panel: 280 });
    expect(now(narrowed, column).width).toBe(1001);
  });

  it("narrows the side bar only where the panes would fall under their minimum", () => {
    const narrow = resized(chosen, column, "width", 481);
    expect(now(narrow)).toMatchObject({ width: 481, sideBar: 481 - 2 - 1 - 161 - 160 });
    expect(now(resized(narrow, column, "width", 901)).sideBar).toBe(260);
  });

  it("lowers the panel only where the editor area would fall under its minimum", () => {
    const tall = resized(resized(defaultSizes, column, "height", 900), column, "panel", 5000);
    expect(now(tall).panel).toBe(686);
    const short = resized(tall, column, "height", 360);
    // 360 - 2 - 35 - 35 - 22 - 120 = 146, and 10 whole rows fit in it
    expect(now(short).panel).toBe(140);
    expect(now(resized(short, column, "height", 900)).panel).toBe(686);
  });

  it("leaves an even gap, so the centred window sits on whole pixels", () => {
    expect(now(resized(defaultSizes, column, "width", 1000)).width).toBe(1001);
    expect(now(resized(defaultSizes, 1200, "width", 1000), 1200).width).toBe(1000);
  });
});

describe("the pointer's move", () => {
  it("widens the window by twice the move of a side edge", () => {
    expect(growth("right", 20, 0)).toBe(40);
    expect(growth("left", -20, 0)).toBe(40);
  });

  it("grows the panel when its divider moves up, and the window when its bottom edge moves down", () => {
    expect(growth("panel", 0, -14)).toBe(14);
    expect(growth("bottom", 0, 14)).toBe(14);
  });
});

describe("a key's step", () => {
  it("moves a part by its pixels", () => {
    expect(nudged(defaultSizes, column, "side-bar", -16).sideBar).toBe(204);
    expect(nudged(defaultSizes, column, "bottom", 64).height).toBe(620);
  });

  it("collapses the side bar from its minimum and brings it back to its minimum", () => {
    const smallest = resized(defaultSizes, column, "sideBar", 120);
    const collapsed = nudged(smallest, column, "side-bar", -16);
    expect(collapsed.sideBar).toBe(0);
    expect(nudged(collapsed, column, "side-bar", 16).sideBar).toBe(120);
  });
});

describe("a reset", () => {
  const chosen: Sizes = { sideBar: 0, split: 0.3, panel: 280, width: 801, height: 700 };

  it("puts one part back at its default and leaves the others", () => {
    expect(reset(chosen, "side-bar")).toEqual({ ...chosen, sideBar: 220 });
    expect(reset(chosen, "split")).toEqual({ ...chosen, split: undefined });
    expect(reset(chosen, "panel")).toEqual({ ...chosen, panel: 224 });
    expect(reset(chosen, "left")).toEqual({ ...chosen, width: undefined });
    expect(reset(chosen, "right")).toEqual({ ...chosen, width: undefined });
    expect(reset(chosen, "bottom")).toEqual({ ...chosen, height: 556 });
  });

  it("of every part gives the default sizes", () => {
    const handles = ["side-bar", "split", "panel", "left", "bottom"] as const;
    expect(handles.reduce(reset, chosen)).toEqual(defaultSizes);
  });
});
