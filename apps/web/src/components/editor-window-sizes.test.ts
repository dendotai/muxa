import { describe, expect, it } from "vitest";
import {
  defaultSizes,
  growth,
  layout,
  nudged,
  type Room,
  reset,
  resized,
  type Sizes,
} from "./editor-window-sizes";

const viewport: Room = { width: 1153, height: 554 };

const now = (sizes: Sizes, room = viewport) => {
  const { sideBar, editor, panel } = layout(sizes, room);
  return { sideBar: sideBar.now, editor: editor.now, panel: panel.now };
};

describe("the default sizes", () => {
  it("are the sizes the styles give the parts in a viewport of 1153 by 554 pixels", () => {
    const sizes = now(defaultSizes);
    expect(sizes).toMatchObject({ sideBar: 220, panel: 224 });
    expect(sizes.editor).toBeCloseTo(499.44, 2);
  });
});

describe("a drag past a limit", () => {
  it("stops the side bar where the editor and the preview are at their minimum", () => {
    const sizes = resized(defaultSizes, viewport, "sideBar", 5000);
    expect(now(sizes)).toMatchObject({ sideBar: 1153 - 1 - 161 - 160, editor: 161 });
  });

  it("collapses the side bar under half its minimum and holds the minimum above it", () => {
    expect(resized(defaultSizes, viewport, "sideBar", 59).sideBar).toBe(0);
    expect(resized(defaultSizes, viewport, "sideBar", 60).sideBar).toBe(120);
    expect(resized(defaultSizes, viewport, "sideBar", -40).sideBar).toBe(0);
  });

  it("brings a collapsed side bar back", () => {
    const collapsed = resized(defaultSizes, viewport, "sideBar", 0);
    expect(now(collapsed).sideBar).toBe(0);
    expect(resized(collapsed, viewport, "sideBar", 90).sideBar).toBe(120);
  });

  it("keeps the editor and the preview at 160 pixels", () => {
    expect(now(resized(defaultSizes, viewport, "editor", 10)).editor).toBe(161);
    expect(now(resized(defaultSizes, viewport, "editor", 5000)).editor).toBe(932 - 160);
  });

  it("keeps the panel between 8 rows and the room the editor area leaves", () => {
    expect(now(resized(defaultSizes, viewport, "panel", 10)).panel).toBe(112);
    // 554 - 35 - 35 - 22 - 120 = 342, and 24 whole rows fit in it
    expect(now(resized(defaultSizes, viewport, "panel", 5000)).panel).toBe(336);
  });

  it("gives the panel whole rows", () => {
    expect(resized(defaultSizes, viewport, "panel", 240).panel).toBe(238);
  });
});

describe("a viewport of another size", () => {
  const chosen = resized(
    resized(resized(defaultSizes, viewport, "sideBar", 260), viewport, "editor", 300),
    viewport,
    "panel",
    280,
  );

  it("keeps the side bar's width, the split's ratio and the panel's height", () => {
    const before = now(chosen);
    const after = now(chosen, { width: 799, height: 554 });
    expect(after).toMatchObject({ sideBar: 260, panel: 280 });
    expect(after.editor / (799 - 261)).toBeCloseTo(before.editor / (1153 - 261), 10);
  });

  it("narrows the side bar only where the panes would fall under their minimum", () => {
    expect(now(chosen, { width: 479, height: 554 }).sideBar).toBe(479 - 1 - 161 - 160);
    expect(now(chosen, { width: 899, height: 554 }).sideBar).toBe(260);
  });

  it("lowers the panel only where the editor area would fall under its minimum", () => {
    const tall: Room = { width: 1153, height: 898 };
    const highPanel = resized(defaultSizes, tall, "panel", 5000);
    expect(now(highPanel, tall).panel).toBe(686);
    // 358 - 35 - 35 - 22 - 120 = 146, and 10 whole rows fit in it
    expect(now(highPanel, { width: 1153, height: 358 }).panel).toBe(140);
    expect(now(highPanel, tall).panel).toBe(686);
  });

  it("leaves the panel its 8 rows in a viewport too low for them and the editor area", () => {
    const { panel } = layout(defaultSizes, { width: 1153, height: 300 });
    expect(panel).toEqual({ now: 112, min: 112, max: 112 });
  });
});

describe("the pointer's move", () => {
  it("widens the side bar and the editor pane by a move to the right", () => {
    expect(growth("side-bar", 20, 5)).toBe(20);
    expect(growth("split", -20, 5)).toBe(-20);
  });

  it("grows the panel when its divider moves up", () => {
    expect(growth("panel", 5, -14)).toBe(14);
  });
});

describe("a key's step", () => {
  it("moves a part by its pixels", () => {
    expect(nudged(defaultSizes, viewport, "side-bar", -16).sideBar).toBe(204);
    expect(nudged(defaultSizes, viewport, "panel", 28).panel).toBe(252);
  });

  it("collapses the side bar from its minimum and brings it back to its minimum", () => {
    const smallest = resized(defaultSizes, viewport, "sideBar", 120);
    const collapsed = nudged(smallest, viewport, "side-bar", -16);
    expect(collapsed.sideBar).toBe(0);
    expect(nudged(collapsed, viewport, "side-bar", 16).sideBar).toBe(120);
  });
});

describe("a reset", () => {
  const chosen: Sizes = { sideBar: 0, split: 0.3, panel: 280 };

  it("puts one part back at its default and leaves the others", () => {
    expect(reset(chosen, "side-bar")).toEqual({ ...chosen, sideBar: 220 });
    expect(reset(chosen, "split")).toEqual({ ...chosen, split: undefined });
    expect(reset(chosen, "panel")).toEqual({ ...chosen, panel: 224 });
  });

  it("of every part gives the default sizes", () => {
    const handles = ["side-bar", "split", "panel"] as const;
    expect(handles.reduce(reset, chosen)).toEqual(defaultSizes);
  });
});
