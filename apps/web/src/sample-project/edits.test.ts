import { describe, expect, it, vi } from "vitest";
import { createSampleProjectEdits } from "./edits";

const files = [
  { path: "a.json", text: "{}" },
  { path: "src/b.ts", text: "const b = 1;" },
];

/** The edits of two files, with each change of a text in the editor and of a saved text. */
function edited() {
  const edits = createSampleProjectEdits(files);
  const typed: string[] = [];
  const saved: [string, boolean][] = [];
  edits.subscribe((path) => {
    typed.push(path);
  });
  edits.subscribeSaves((path, reset) => {
    saved.push([path, reset]);
  });
  return { edits, typed, saved };
}

describe("the edits of the sample project", () => {
  it("gives a file the text it started with, in the editor and saved", () => {
    const { edits } = edited();
    expect(edits.text("a.json")).toBe("{}");
    expect(edits.savedText("a.json")).toBe("{}");
    expect(edits.isUnsaved("a.json")).toBe(false);
    expect(edits.isModified("a.json")).toBe(false);
  });

  it("keeps a typed text in the editor, and leaves the saved text and the other files", () => {
    const { edits, typed, saved } = edited();
    edits.setText("a.json", "[]");
    expect(edits.text("a.json")).toBe("[]");
    expect(edits.savedText("a.json")).toBe("{}");
    expect(edits.isUnsaved("a.json")).toBe(true);
    expect(edits.isModified("a.json")).toBe(true);
    expect(edits.text("src/b.ts")).toBe("const b = 1;");
    expect(edits.isUnsaved("src/b.ts")).toBe(false);
    expect(typed).toEqual(["a.json"]);
    expect(saved).toEqual([]);
  });

  it("never saves a typed text by itself, however long the visitor waits", () => {
    vi.useFakeTimers();
    try {
      const { edits, saved } = edited();
      edits.setText("a.json", "[]");
      vi.advanceTimersByTime(10_000);
      expect(edits.savedText("a.json")).toBe("{}");
      expect(edits.isUnsaved("a.json")).toBe(true);
      expect(saved).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the unsaved text of a file while the visitor edits and saves another", () => {
    const { edits, saved } = edited();
    edits.setText("a.json", "[]");
    edits.setText("src/b.ts", "const b = 2;");
    edits.save("src/b.ts");
    expect(edits.text("a.json")).toBe("[]");
    expect(edits.savedText("a.json")).toBe("{}");
    expect(edits.isUnsaved("a.json")).toBe(true);
    expect(edits.isUnsaved("src/b.ts")).toBe(false);
    expect(saved).toEqual([["src/b.ts", false]]);
  });

  it("makes the text in the editor the saved text at a save, and tells a listener of the saves", () => {
    const { edits, saved } = edited();
    edits.setText("a.json", "[]");
    edits.save("a.json");
    expect(edits.savedText("a.json")).toBe("[]");
    expect(edits.isUnsaved("a.json")).toBe(false);
    expect(edits.isModified("a.json")).toBe(true);
    expect(saved).toEqual([["a.json", false]]);
  });

  it("tells no listener at a save of a file with no unsaved text", () => {
    const { edits, saved } = edited();
    edits.save("a.json");
    edits.setText("a.json", "[]");
    edits.save("a.json");
    edits.save("a.json");
    expect(saved).toEqual([["a.json", false]]);
  });

  it("writes a file as a program does, in the editor and saved at once", () => {
    const { edits, typed, saved } = edited();
    edits.setText("a.json", "[1]");
    edits.writeFile("a.json", "[1, 2]");
    expect(edits.text("a.json")).toBe("[1, 2]");
    expect(edits.isUnsaved("a.json")).toBe(false);
    expect(typed).toEqual(["a.json", "a.json"]);
    expect(saved).toEqual([["a.json", false]]);
  });

  it("counts a file as not modified once its first text is back and saved", () => {
    const { edits } = edited();
    edits.writeFile("a.json", "[]");
    edits.setText("a.json", "{}");
    expect(edits.isModified("a.json")).toBe(true);
    edits.save("a.json");
    expect(edits.isModified("a.json")).toBe(false);
  });

  it("has no text for a path that is no file of the project", () => {
    const { edits, typed } = edited();
    edits.setText("c.txt", "c");
    edits.writeFile("c.txt", "c");
    edits.save("c.txt");
    expect(edits.text("c.txt")).toBeUndefined();
    expect(edits.savedText("c.txt")).toBeUndefined();
    expect(edits.isModified("c.txt")).toBe(false);
    expect(typed).toEqual([]);
  });

  it("tells a listener the path of each change, and not a text set again", () => {
    const edits = createSampleProjectEdits(files);
    const changed: string[] = [];
    const unsubscribe = edits.subscribe((path) => {
      changed.push(path);
    });
    edits.setText("a.json", "[]");
    edits.setText("a.json", "[]");
    edits.setText("src/b.ts", "");
    expect(changed).toEqual(["a.json", "src/b.ts"]);
    unsubscribe();
    edits.setText("a.json", "1");
    expect(changed).toEqual(["a.json", "src/b.ts"]);
  });

  it("resets the saved text and the unsaved text of every file, and tells each listener", () => {
    const { edits } = edited();
    edits.writeFile("src/b.ts", "const b = 2;");
    edits.setText("a.json", "[]");
    const typed: string[] = [];
    const saved: [string, boolean][] = [];
    edits.subscribe((path) => {
      typed.push(path);
    });
    edits.subscribeSaves((path, reset) => {
      saved.push([path, reset]);
    });
    edits.reset();
    expect(edits.text("src/b.ts")).toBe("const b = 1;");
    expect(edits.savedText("src/b.ts")).toBe("const b = 1;");
    expect(edits.isUnsaved("a.json")).toBe(false);
    expect(edits.isModified("a.json")).toBe(false);
    expect(typed).toEqual(["a.json", "src/b.ts"]);
    expect(saved).toEqual([["src/b.ts", true]]);
  });
});
