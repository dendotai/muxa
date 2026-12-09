import { describe, expect, it } from "vitest";
import { processListTitle, sampleProject } from "./sample-project";

describe("the process list title", () => {
  it("is the processListTitle setting", () => {
    const root = JSON.stringify({ name: "shop", muxa: { processListTitle: "Dev stack" } });
    expect(processListTitle("dir", root)).toBe("Dev stack");
  });

  it("is the name in package.json when there is no setting", () => {
    expect(processListTitle("dir", JSON.stringify({ name: "shop", muxa: {} }))).toBe("shop");
  });

  it("is the directory name when package.json has no name, is no JSON, or is missing", () => {
    expect(processListTitle("dir", JSON.stringify({ name: " " }))).toBe("dir");
    expect(processListTitle("dir", "{")).toBe("dir");
    expect(processListTitle("dir", undefined)).toBe("dir");
  });

  it("is corner-shop for the sample project", () => {
    expect(processListTitle(sampleProject.dir, sampleProject.rootPackageJson)).toBe("corner-shop");
  });
});
