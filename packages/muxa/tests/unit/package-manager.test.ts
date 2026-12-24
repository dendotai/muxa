import * as fs from "node:fs";
import * as path from "node:path";
import { discoverWithFake, discoverWithPath } from "@tests/helpers/fake-package-manager";
import { cleanupFixture, createTempWorkspace } from "@tests/helpers/fixture-helpers";
import { scriptCommand } from "@tests/helpers/script-command";
import { afterEach, describe, expect, it, vi } from "vitest";
import { discoverWorkspaces, type PackageManager, runCommand } from "@/workspace";

let dir: string;
afterEach(() => cleanupFixture(dir));

/** A root package.json with a `dev` script and the extra fields */
function writeRoot(extra: Record<string, unknown> = {}): void {
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "root", scripts: { dev: "vite" }, ...extra }, null, 2),
  );
}

const devCommand = (workspace: ReturnType<typeof discoverWorkspaces>) =>
  scriptCommand(workspace, ".", "dev").command;

describe("Workspace: package manager", () => {
  it.each<[string, PackageManager]>([
    ["bun.lock", "bun"],
    ["bun.lockb", "bun"],
    ["yarn.lock", "yarn"],
    ["pnpm-lock.yaml", "pnpm"],
    ["package-lock.json", "npm"],
  ])("runs scripts with the manager that %s names", async (lockfile, manager) => {
    dir = createTempWorkspace("muxa-pm-test");
    writeRoot();
    fs.writeFileSync(path.join(dir, lockfile), "");

    const workspace = await discoverWithFake(manager, dir);

    expect(workspace.namedManager).toBe(manager);
    expect(devCommand(workspace)).toBe(`${manager} run dev`);
    expect(workspace.fallbackWarning).toBeUndefined();
  });

  it("runs scripts with npm, and names no manager, when nothing names one", () => {
    dir = createTempWorkspace("muxa-pm-test");
    writeRoot();

    const workspace = discoverWorkspaces(dir);

    expect(workspace.namedManager).toBeNull();
    expect(devCommand(workspace)).toBe("npm run dev");
    expect(workspace.fallbackWarning).toBeUndefined();
  });

  it("names the lockfile's manager and runs scripts with npm when it is not in PATH", () => {
    dir = createTempWorkspace("muxa-pm-test");
    writeRoot();
    fs.writeFileSync(path.join(dir, "yarn.lock"), "");

    const workspace = discoverWithPath(dir, "/nonexistent");

    expect(workspace.namedManager).toBe("yarn");
    expect(devCommand(workspace)).toBe("npm run dev");
    expect(workspace.fallbackWarning).toBe("yarn is not in PATH, so muxa runs scripts with npm.");
  });

  it("runs scripts with npm when PATH is not set, or holds a directory with the manager's name", () => {
    dir = createTempWorkspace("muxa-pm-test");
    writeRoot();
    fs.writeFileSync(path.join(dir, "yarn.lock"), "");
    fs.mkdirSync(path.join(dir, "bin", "yarn"), { recursive: true });
    expect(devCommand(discoverWithPath(dir, path.join(dir, "bin")))).toBe("npm run dev");

    vi.stubEnv("PATH", undefined);
    try {
      expect(devCommand(discoverWorkspaces(dir))).toBe("npm run dev");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  describe("on Windows", () => {
    const platform = process.platform;
    afterEach(() => {
      Object.defineProperty(process, "platform", { value: platform, configurable: true });
      vi.unstubAllEnvs();
    });

    /** A Workspace with `yarn.lock`, read on win32 with a `PATH` of one directory, in double quotes when `quoted`, that holds `file` */
    const discoverOnWindows = (file: string, quoted: boolean, pathext?: string) => {
      dir = createTempWorkspace("muxa-pm-test");
      writeRoot();
      fs.writeFileSync(path.join(dir, "yarn.lock"), "");
      const binDir = path.join(dir, "bin");
      fs.mkdirSync(binDir);
      fs.writeFileSync(path.join(binDir, file), "", { mode: 0o755 });
      Object.defineProperty(process, "platform", { value: "win32", configurable: true });
      vi.stubEnv("PATHEXT", pathext);
      return discoverWithPath(dir, quoted ? `"${binDir}"` : binDir);
    };

    it("finds the manager by an extension of PATHEXT, in a PATH directory in double quotes", () => {
      expect(devCommand(discoverOnWindows("yarn.CMD", true, ".EXE;.CMD"))).toBe("yarn run dev");
    });

    it("finds the manager by the extensions Windows gives when PATHEXT is not set", () => {
      expect(devCommand(discoverOnWindows("yarn.BAT", false))).toBe("yarn run dev");
    });

    it("runs scripts with npm when the manager's file has no extension of PATHEXT", () => {
      expect(devCommand(discoverOnWindows("yarn", false, ".EXE;.CMD"))).toBe("npm run dev");
    });
  });

  it("names the lockfile's manager over the packageManager field", () => {
    dir = createTempWorkspace("muxa-pm-test");
    writeRoot({ packageManager: "pnpm@8.0.0" });
    fs.writeFileSync(path.join(dir, "bun.lockb"), "");

    expect(discoverWorkspaces(dir).namedManager).toBe("bun");
  });

  it.each<[string, PackageManager]>([
    ["npm@9.0.0", "npm"],
    ["yarn@1.22.19", "yarn"],
    ["pnpm@8.6.0", "pnpm"],
    ["bun@1.0.0", "bun"],
  ])("names the manager of the packageManager field %s", async (field, manager) => {
    dir = createTempWorkspace("muxa-pm-test");
    writeRoot({ packageManager: field });

    const workspace = await discoverWithFake(manager, dir);

    expect(workspace.namedManager).toBe(manager);
    expect(devCommand(workspace)).toBe(`${manager} run dev`);
  });

  it.each(["invalid-format", "npm", "@9.0.0", "unknownpm@1.0.0"])(
    "names no manager for the packageManager field %s",
    (field) => {
      dir = createTempWorkspace("muxa-pm-test");
      writeRoot({ packageManager: field });

      const workspace = discoverWorkspaces(dir);

      expect(workspace.namedManager).toBeNull();
      expect(devCommand(workspace)).toBe("npm run dev");
    },
  );

  it("names no manager for a package.json it cannot read, and says why with MUXA_DEBUG", () => {
    dir = createTempWorkspace("muxa-pm-test");
    fs.writeFileSync(path.join(dir, "package.json"), "{ invalid json");
    const errorMessages: string[] = [];
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation((...args: unknown[]) => errorMessages.push(args.join(" ")));
    process.env.MUXA_DEBUG = "1";
    try {
      expect(discoverWorkspaces(dir).namedManager).toBeNull();
    } finally {
      delete process.env.MUXA_DEBUG;
      errorSpy.mockRestore();
    }
    expect(errorMessages.some((msg) => msg.includes("Failed to read package.json"))).toBe(true);
  });
});

describe("Workspace: script check", () => {
  it("gives the command and the Package directory of a script", () => {
    dir = createTempWorkspace("muxa-validate-test");
    writeRoot();

    const { command, dir: packageDir, info } = scriptCommand(discoverWorkspaces(dir), ".", "dev");

    expect({ command, packageDir, name: info.name }).toEqual({
      command: "npm run dev",
      packageDir: dir,
      name: "root",
    });
  });

  it("names package.json at the line of scripts and every script", () => {
    dir = createTempWorkspace("muxa-validate-test");
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "test-pkg", scripts: { dev: "vite", build: "vite build" } }, null, 2),
    );

    expect(() => scriptCommand(discoverWorkspaces(dir), ".", "start")).toThrow(
      `Script 'start' not found in test-pkg (${path.join(dir, "package.json")}:3)\nAvailable scripts: build, dev`,
    );
  });

  it("says no scripts are defined when package.json has none", () => {
    dir = createTempWorkspace("muxa-validate-test");
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "test-pkg" }));

    expect(() => scriptCommand(discoverWorkspaces(dir), ".", "start")).toThrow(
      `Script 'start' not found in test-pkg (${path.join(dir, "package.json")})\nNo scripts defined in package.json`,
    );
  });
});

describe("runCommand", () => {
  it("gives the run command of each manager", () => {
    expect(runCommand("npm")).toBe("npm run");
    expect(runCommand("yarn")).toBe("yarn run");
    expect(runCommand("pnpm")).toBe("pnpm run");
    expect(runCommand("bun")).toBe("bun run");
    expect(runCommand("deno")).toBe("deno task");
  });
});
