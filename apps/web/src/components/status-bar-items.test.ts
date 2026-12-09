import { describe, expect, it } from "vitest";
import { createSampleProjectEdits } from "../sample-project/edits";
import { saveItem } from "./status-bar-items";

const files = [
  { path: "a.json", text: "{}" },
  { path: "src/b.ts", text: "const b = 1;" },
];

describe("the Save item of the status bar", () => {
  const edits = createSampleProjectEdits(files);
  const item = (path: string | undefined) =>
    saveItem(path === undefined ? undefined : { path, unsaved: edits.isUnsaved(path) });

  it("names the open file, and reacts only while that file has unsaved text", () => {
    expect(item("src/b.ts")).toEqual({ name: "Save b.ts", enabled: false });
    edits.setText("src/b.ts", "const b = 2;");
    expect(item("src/b.ts")).toEqual({ name: "Save b.ts", enabled: true });
    expect(item("a.json")).toEqual({ name: "Save a.json", enabled: false });
    edits.save("src/b.ts");
    expect(item("src/b.ts")).toEqual({ name: "Save b.ts", enabled: false });
  });

  it("does not react while no file is open", () => {
    edits.setText("a.json", "[]");
    expect(item(undefined)).toEqual({ name: "Save", enabled: false });
  });
});
