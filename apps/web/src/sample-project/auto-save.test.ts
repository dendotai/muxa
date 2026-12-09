import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { autoSaveDelay, linkAutoSave } from "./auto-save";
import { createSampleProjectEdits } from "./edits";
import { createOpenFile } from "./open-file";

const files = [
  { path: "a.json", text: "{}" },
  { path: "src/b.ts", text: "const b = 1;" },
];

describe("the save of a file with no key pressed for it", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("comes once, a second after the last key of a burst", () => {
    const edits = createSampleProjectEdits(files);
    linkAutoSave(edits);
    const saved = vi.fn();
    edits.subscribeSaves(saved);
    for (const text of ["[", "[1", "[1]"]) {
      edits.setText("a.json", text);
      vi.advanceTimersByTime(autoSaveDelay - 1);
    }
    expect(saved).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(saved).toHaveBeenCalledTimes(1);
    expect(edits.savedText("a.json")).toBe("[1]");
  });

  it("waits for each file on its own", () => {
    const edits = createSampleProjectEdits(files);
    linkAutoSave(edits);
    edits.setText("a.json", "[]");
    vi.advanceTimersByTime(autoSaveDelay / 2);
    edits.setText("src/b.ts", "const b = 2;");
    vi.advanceTimersByTime(autoSaveDelay / 2);
    expect(edits.isUnsaved("a.json")).toBe(false);
    expect(edits.isUnsaved("src/b.ts")).toBe(true);
  });

  it("does not come for a text that is the saved one again", () => {
    const edits = createSampleProjectEdits(files);
    linkAutoSave(edits);
    const saved = vi.fn();
    edits.subscribeSaves(saved);
    edits.setText("a.json", "[]");
    edits.setText("a.json", "{}");
    vi.advanceTimersByTime(autoSaveDelay);
    expect(saved).not.toHaveBeenCalled();
  });

  it("ends with the returned function", () => {
    const edits = createSampleProjectEdits(files);
    const unlink = linkAutoSave(edits);
    edits.setText("a.json", "[]");
    unlink();
    vi.advanceTimersByTime(autoSaveDelay);
    expect(edits.isUnsaved("a.json")).toBe(true);
  });
});

describe("the file the editor shows", () => {
  it("is saved at once when the editor shows another file", () => {
    const edits = createSampleProjectEdits(files);
    const openFile = createOpenFile("a.json", edits);
    edits.setText("a.json", "[]");
    openFile.open("src/b.ts");
    expect(openFile.get()).toBe("src/b.ts");
    expect(edits.savedText("a.json")).toBe("[]");
  });

  it("is saved at once when the editor closes it", () => {
    const edits = createSampleProjectEdits(files);
    const openFile = createOpenFile("a.json", edits);
    edits.setText("a.json", "[]");
    openFile.open(undefined);
    expect(openFile.get()).toBeUndefined();
    expect(edits.isUnsaved("a.json")).toBe(false);
  });

  it("keeps its unsaved text when the editor opens it again", () => {
    const edits = createSampleProjectEdits(files);
    const openFile = createOpenFile("a.json", edits);
    const listener = vi.fn();
    openFile.subscribe(listener);
    edits.setText("a.json", "[]");
    openFile.open("a.json");
    expect(edits.isUnsaved("a.json")).toBe(true);
    expect(listener).not.toHaveBeenCalled();
  });
});
