import { describe, expect, it } from "vitest";
import { createSampleProjectEdits } from "./edits";

const files = [
  { path: "a.json", text: "{}" },
  { path: "src/b.ts", text: "const b = 1;" },
];

describe("the edits of the sample project", () => {
  it("gives a file the text it started with", () => {
    const edits = createSampleProjectEdits(files);
    expect(edits.text("a.json")).toBe("{}");
    expect(edits.isModified("a.json")).toBe(false);
  });

  it("keeps the text set for a file and leaves the other files", () => {
    const edits = createSampleProjectEdits(files);
    edits.setText("a.json", "[]");
    expect(edits.text("a.json")).toBe("[]");
    expect(edits.isModified("a.json")).toBe(true);
    expect(edits.text("src/b.ts")).toBe("const b = 1;");
    expect(edits.isModified("src/b.ts")).toBe(false);
  });

  it("counts a file as not modified once its first text is back", () => {
    const edits = createSampleProjectEdits(files);
    edits.setText("a.json", "[]");
    edits.setText("a.json", "{}");
    expect(edits.isModified("a.json")).toBe(false);
  });

  it("has no text for a path that is no file of the project", () => {
    const edits = createSampleProjectEdits(files);
    edits.setText("c.txt", "c");
    expect(edits.text("c.txt")).toBeUndefined();
    expect(edits.isModified("c.txt")).toBe(false);
  });

  it("tells a listener the path of each change, and not a text set again", () => {
    const edits = createSampleProjectEdits(files);
    const changed: string[] = [];
    const unsubscribe = edits.subscribe((path) => changed.push(path));
    edits.setText("a.json", "[]");
    edits.setText("a.json", "[]");
    edits.setText("src/b.ts", "");
    expect(changed).toEqual(["a.json", "src/b.ts"]);
    unsubscribe();
    edits.setText("a.json", "1");
    expect(changed).toEqual(["a.json", "src/b.ts"]);
  });

  it("resets every modified file and tells a listener each one", () => {
    const edits = createSampleProjectEdits(files);
    edits.setText("src/b.ts", "const b = 2;");
    const changed: string[] = [];
    edits.subscribe((path) => changed.push(path));
    edits.reset();
    expect(edits.text("src/b.ts")).toBe("const b = 1;");
    expect(edits.isModified("src/b.ts")).toBe(false);
    expect(changed).toEqual(["src/b.ts"]);
  });
});
