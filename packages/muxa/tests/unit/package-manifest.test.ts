import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

const manifest = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, "../../package.json"), "utf8"),
) as Record<string, unknown>;

describe("package.json", () => {
  // dist/index.js runs the CLI on load, so an entry point for import would start it
  it("gives an import no entry point", () => {
    expect(manifest).not.toHaveProperty("main");
    expect(manifest).not.toHaveProperty("exports");
    expect(manifest).not.toHaveProperty("types");
  });

  it("keeps the muxa command", () => {
    expect(manifest.bin).toEqual({ muxa: "dist/index.js" });
  });
});
