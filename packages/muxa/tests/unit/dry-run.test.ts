import * as fs from "node:fs";
import * as path from "node:path";
import { recordedContext } from "@tests/helpers/command-context";
import { withFakeDocker } from "@tests/helpers/fake-docker";
import { createRootDir, createTempDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { parseStart } from "@tests/helpers/parse-start";
import { lsJson, type ScriptedDekit, scriptedDekit } from "@tests/helpers/scripted-dekit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDryRun } from "@/dry-run";

beforeEach(() => {
  vi.stubEnv("XDG_STATE_HOME", createTempDir("muxa-state"));
});
afterEach(() => {
  deleteCreatedDirs();
  vi.unstubAllEnvs();
});

/** Runs `muxa --dry-run` with `args` and no terminal; a question fails the test */
const dryRun = (cwd: string, args: string[], dekit: ScriptedDekit = scriptedDekit()) => {
  const context = recordedContext(cwd, { dekit, interactive: false, testMode: false });
  const code = runDryRun(parseStart(["--dry-run", ...args]), context);
  return { code, lines: context.lines };
};

const printed = (lines: string[]) =>
  lines
    .filter((line) => line.startsWith("log: "))
    .map((line) => line.slice("log: ".length))
    .join("\n");

describe("muxa --dry-run", () => {
  it("lists each process with its command, directory, check, and the processes it waits for", () => {
    const { code, lines } = dryRun(createRootDir(), [
      ...["-c", "echo db", "db", "--ready", "tcp:5432"],
      ...["-c", "echo api", "api", "--dep", "db"],
    ]);
    expect(printed(lines)).toBe(
      [
        "muxa would start 2 processes:",
        "",
        "db",
        "  command:    echo db",
        "  directory:  .",
        "  ready when: tcp:5432",
        "",
        "api",
        "  command:    echo api",
        "  directory:  .",
        "  waits for:  db",
      ].join("\n"),
    );
    expect(code).toBe(0);
  });

  it("names a package's directory from the current one", () => {
    const cwd = createRootDir();
    fs.writeFileSync(
      path.join(cwd, "package.json"),
      JSON.stringify({ name: "root", workspaces: ["packages/*"] }),
    );
    const web = path.join(cwd, "packages", "web");
    fs.mkdirSync(web, { recursive: true });
    fs.writeFileSync(path.join(web, "package.json"), JSON.stringify({ name: "@shop/web" }));
    const { lines } = dryRun(cwd, ["-w", "web", "npx vite"]);
    expect(printed(lines)).toContain("  command:    npx vite\n  directory:  packages/web");
  });

  it("starts nothing, writes nothing, and asks nothing", () => {
    const cwd = createRootDir();
    const before = fs.readdirSync(cwd);
    const dekit = scriptedDekit();
    dryRun(cwd, ["echo 1", "echo 2"], dekit);
    expect(dekit.calls).toEqual([]);
    expect(dekit.written.size).toBe(0);
    expect(fs.readdirSync(cwd)).toEqual(before);
  });

  it("warns of two processes with one name, with no question", () => {
    const { code, lines } = dryRun(createRootDir(), ["-c", "echo 1", "web", "-c", "echo 2", "web"]);
    expect(lines[0]).toBe("error: Warning: Duplicate tab name detected: web");
    expect(printed(lines)).toContain("muxa would start 2 processes:");
    expect(code).toBe(0);
  });

  it("stops on the error of a start", () => {
    expect(() => dryRun(createRootDir(), ["-c", "echo 1", "web", "--dep", "db"])).toThrow("db");
  });

  it("shows an image by its name, with no value of its environment", () => {
    const { lines } = dryRun(createRootDir(), [
      ...["-i", "POSTGRES_PASSWORD=secret", "postgres:16", "db"],
    ]);
    expect(printed(lines)).toBe(
      "muxa would start 1 process:\n\ndb\n  image:      postgres:16\n  directory:  .",
    );
    expect(lines.join("\n")).not.toContain("secret");
  });

  it("shows a Compose service, and the one that it needs", async () => {
    const services = { services: { db: {}, api: { depends_on: { db: {} } } } };
    await withFakeDocker(services, (PATH) => {
      vi.stubEnv("PATH", PATH);
      const { lines } = dryRun(createRootDir(), ["-d", "api"]);
      expect(printed(lines)).toBe(
        [
          "muxa would start 2 processes:",
          "",
          "api",
          "  service:    api (Docker Compose)",
          "  directory:  .",
          "  waits for:  db",
          "",
          "db",
          "  service:    db (Docker Compose)",
          "  directory:  .",
          "  needed by:  api",
        ].join("\n"),
      );
    });
  });

  describe("beside a muxa that runs in the directory", () => {
    const runnerWithWeb = (cwd: string) => {
      const root = path.join(cwd, ".muxa", "runners", "root");
      fs.mkdirSync(root, { recursive: true });
      fs.writeFileSync(path.join(root, "dekit.yaml"), "tasks: {}\n");
      const web = {
        path: "web",
        state: "running",
        live: true,
        spec: { label: "web", cmd: "echo 1", cwd },
      };
      return scriptedDekit({ read: () => lsJson(web) });
    };

    it("says which process runs already", () => {
      const cwd = createRootDir();
      const { lines } = dryRun(
        cwd,
        ["-c", "echo 1", "web", "-c", "echo api", "api"],
        runnerWithWeb(cwd),
      );
      expect(printed(lines)).toBe(
        [
          "muxa would start 1 process:",
          "",
          "api",
          "  command:    echo api",
          "  directory:  .",
          "",
          "Already running: web",
        ].join("\n"),
      );
    });

    it("says that nothing would start", () => {
      const cwd = createRootDir();
      const { lines } = dryRun(cwd, ["-c", "echo 1", "web"], runnerWithWeb(cwd));
      expect(printed(lines)).toBe("muxa would start nothing.\n\nAlready running: web");
    });

    it("names the command that a process would replace", () => {
      const cwd = createRootDir();
      const { lines } = dryRun(cwd, ["-c", "echo 2", "web"], runnerWithWeb(cwd));
      expect(printed(lines)).toBe(
        "muxa would start 1 process:\n\nweb\n  command:    echo 2\n  replaces:   echo 1\n  directory:  .",
      );
    });
  });
});
