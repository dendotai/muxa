import { runMuxa } from "@tests/helpers/muxa-runner";
import { describe, expect, it } from "vitest";
import { OPTIONS } from "@/options";

describe("Muxa CLI Integration > Help and Version", () => {
  it("should show help when no arguments provided", async () => {
    const result = await runMuxa([]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("muxa");
    expect(result.stdout).toContain("Run multiple processes with monorepo awareness");
    expect(result.stdout).toContain("Usage:");
  });

  it("should show help with --help", async () => {
    const result = await runMuxa(["--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Usage:");
    expect(result.stdout).toContain("-c, --command");
    expect(result.stdout).toContain("-s, --script");
    expect(result.stdout).toContain("-w, --workspace");
  });

  it("lists every option of the options table, with its argument and description", async () => {
    const result = await runMuxa(["--help"]);
    // --help wraps a long description, so its words are compared with the spaces between them joined
    const flat = result.stdout.replace(/\s+/g, " ");
    for (const option of OPTIONS) {
      const words = option.short ? `${option.short}, ${option.long}` : option.long;
      const label = option.argument ? `${words} ${option.argument}` : words;
      expect(flat).toContain(`${label} ${option.description}`);
    }
  });

  it("lists muxa migrate and muxa check", async () => {
    const result = await runMuxa(["--help"]);
    expect(result.stdout).toContain("muxa migrate [--dry-run] [--yes]");
    expect(result.stdout).toContain("muxa check");
  });

  it("should show help with -h", async () => {
    const result = await runMuxa(["-h"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Usage:");
  });

  it("should show version", async () => {
    const result = await runMuxa(["--version"]);
    expect(result.code).toBe(0);
    expect(result.stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("should show version with -V", async () => {
    const result = await runMuxa(["-V"]);
    expect(result.code).toBe(0);
    expect(result.stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
