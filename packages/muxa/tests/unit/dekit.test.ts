import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { dekitBinaryPath } from "@/dekit";

const cliDir = "/store/@dekit/cli";

/**
 * A strict install (pnpm with `hoist=false`): muxa sees only `@dekit/cli`, and only `@dekit/cli`
 * sees the platform packages.
 */
function strictInstall(platformPackages: Record<string, string>) {
  return (from: string) => (id: string) => {
    const name = id.replace(/\/package\.json$/, "");
    const dir =
      from === path.join(cliDir, "package.json")
        ? platformPackages[name]
        : name === "@dekit/cli"
          ? cliDir
          : undefined;
    if (!dir) throw new Error(`Cannot find module '${id}'`);
    return path.join(dir, "package.json");
  };
}

describe("dekitBinaryPath", () => {
  it("finds the installed binary for this machine", () => {
    const binary = dekitBinaryPath();
    expect(fs.statSync(binary).mode & 0o111).not.toBe(0);
  });

  it("resolves the platform package from @dekit/cli", () => {
    const resolver = strictInstall({
      "@dekit/dekit-linux-arm64": "/store/@dekit/dekit-linux-arm64",
    });
    expect(dekitBinaryPath("linux", "arm64", resolver)).toBe(
      "/store/@dekit/dekit-linux-arm64/bin/dekit",
    );
  });

  it("names the Windows binary dekit.exe", () => {
    const resolver = strictInstall({
      "@dekit/dekit-win32-x64": "/store/@dekit/dekit-win32-x64",
    });
    expect(dekitBinaryPath("win32", "x64", resolver)).toBe(
      path.join("/store/@dekit/dekit-win32-x64", "bin", "dekit.exe"),
    );
  });

  it("names the missing package when dekit ships no binary for the machine", () => {
    expect(() => dekitBinaryPath("freebsd", "x64", strictInstall({}))).toThrow(
      "dekit has no binary for freebsd x64 (missing @dekit/dekit-freebsd-x64)",
    );
  });
});
