import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

const manifest = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, "../../package.json"), "utf8"),
) as Record<string, unknown>;

describe("package.json", () => {
  // dist/index.js runs the CLI on load, so an entry point for import would start it
  it("gives an import no entry point to the CLI", () => {
    expect(manifest).not.toHaveProperty("main");
    expect(manifest).not.toHaveProperty("types");
    const exports = manifest.exports as Record<string, unknown>;
    expect(Object.keys(exports)).not.toContain(".");
    expect(JSON.stringify(exports)).not.toContain("dist/index.js");
  });

  it("keeps the muxa command", () => {
    expect(manifest.bin).toEqual({ muxa: "dist/index.js" });
  });
});
