import { describe, expect, it } from "vitest";
import { fileKind, languageNames } from "./file-kind";
import { sampleFiles } from "./files";

describe("the kind of a file", () => {
  it("follows the file type", () => {
    expect(fileKind("web/src/App.tsx")).toBe("tsx");
    expect(fileKind("web/src/api.ts")).toBe("ts");
    expect(fileKind("package.json")).toBe("json");
    expect(fileKind("config.yaml")).toBe("yaml");
    expect(fileKind("config.yml")).toBe("yaml");
    expect(fileKind("README.md")).toBeUndefined();
  });

  it("is a Compose file by its name, before its file type", () => {
    for (const name of [
      "compose.yaml",
      "compose.yml",
      "compose.override.yaml",
      "deploy/docker-compose.yml",
      "docker-compose.prod.yaml",
    ]) {
      expect(fileKind(name), name).toBe("compose");
    }
    expect(fileKind("composer.yaml")).toBe("yaml");
    expect(languageNames.compose).toBe("Compose");
  });

  it("is known for every file of the sample project", () => {
    for (const { path } of sampleFiles) expect(fileKind(path), path).toBeDefined();
  });
});
