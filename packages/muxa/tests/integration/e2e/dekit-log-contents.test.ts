import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { text as streamText } from "node:stream/consumers";
import { muxaPath, muxaRuntime } from "@tests/helpers/constants";
import { logDir, readLog, startLine } from "@tests/helpers/dekit-session";
import { createRootDir, createTempDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { quit, runInTerminal } from "@tests/helpers/terminal-runner";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(deleteCreatedDirs);

// Each run starts dekit and waits for its screen, which takes longer than a test-mode run
vi.setConfig({ testTimeout: 15000 });

describe("log files of a dekit session", () => {
  it("hold a process that is not selected and the lines that scrolled off", async () => {
    const cwd = createRootDir();
    const count = (word: string) =>
      `for i in $(seq 1 200); do echo ${word}-$i.; done; echo ${word}-end`;
    const run = runInTerminal(["-c", count("shown"), "selected", "-c", count("hidden"), "other"], {
      cwd,
    });
    await run.waitFor(/shown-end/);
    await run.waitFor(/other\s+DOWN(?! \()/);
    expect(run.output()).not.toContain("hidden-");
    expect(await quit(run)).toBe(0);

    for (const [file, word] of [
      ["selected.log", "shown"],
      ["other.log", "hidden"],
    ] as const) {
      const log = readLog(cwd, file);
      for (let i = 1; i <= 200; i++) expect(log).toContain(`${word}-${i}.`);
    }
  });

  it("stay out of git without an edit to the project's .gitignore", async () => {
    const cwd = createRootDir();
    fs.writeFileSync(path.join(cwd, ".gitignore"), "dist/\n");
    const run = runInTerminal(["-c", "echo hi", "api"], { cwd });
    await run.waitFor(/api\s+DOWN(?! \()/);
    expect(await quit(run)).toBe(0);
    expect(fs.readFileSync(path.join(cwd, ".muxa", ".gitignore"), "utf-8")).toBe("*\n");
    expect(fs.readFileSync(path.join(cwd, ".gitignore"), "utf-8")).toBe("dist/\n");
  });

  describe("in a directory with no package.json", () => {
    const start = (dir: string, env: (home: string) => Record<string, string>) => {
      // The real path, as muxa gets it from process.cwd()
      const home = fs.realpathSync(createTempDir());
      const cwd = path.join(home, dir);
      fs.mkdirSync(cwd, { recursive: true });
      const run = runInTerminal(["-c", "echo hi", "api"], { cwd, env: env(home) });
      return { home, cwd, run };
    };
    const expectLog = (file: string) => {
      const log = fs.readFileSync(file, "utf-8");
      expect(log.replace(startLine, "start ")).toBe("start hi\r\n");
    };
    const onlyDir = (logs: string) => {
      const dirs = fs.readdirSync(logs);
      expect(dirs).toHaveLength(1);
      return dirs[0] ?? "";
    };

    it("are in ~/.local/state, in a directory of their own", async () => {
      const { home, cwd, run } = start("Загрузки/my_files", (home) => ({
        HOME: home,
        XDG_STATE_HOME: "",
      }));
      await run.waitFor(/api\s+DOWN(?! \()/);
      expect(await quit(run)).toBe(0);

      const logs = path.join(home, ".local", "state", "muxa", "logs");
      const dir = onlyDir(logs);
      expect(dir).toMatch(/_Загрузки_my_files-[0-9a-f]{8}$/);
      expectLog(path.join(logs, dir, "api.log"));
      expect(fs.existsSync(path.join(cwd, ".muxa"))).toBe(false);
    });

    it("are in XDG_STATE_HOME when it is set", async () => {
      const { home, run } = start("work", (home) => ({
        HOME: home,
        XDG_STATE_HOME: path.join(home, "state"),
      }));
      await run.waitFor(/api\s+DOWN(?! \()/);
      expect(await quit(run)).toBe(0);
      const logs = path.join(home, "state", "muxa", "logs");
      expectLog(path.join(logs, onlyDir(logs), "api.log"));
      expect(fs.existsSync(path.join(home, ".local", "state", "muxa"))).toBe(false);
    });

    it("are in a directory with a short enough name for a deep path", async () => {
      const deep = Array.from({ length: 30 }, (_, i) => `папка-${i}-x`).join("/");
      const { home, run } = start(deep, (home) => ({
        HOME: home,
        XDG_STATE_HOME: path.join(home, "state"),
      }));
      await run.waitFor(/api\s+DOWN(?! \()/);
      expect(await quit(run)).toBe(0);
      const logs = path.join(home, "state", "muxa", "logs");
      const [dir] = fs.readdirSync(logs);
      expect(dir).toMatch(/_папка-28-x_папка-29-x-[0-9a-f]{8}$/);
      expect(Buffer.byteLength(dir ?? "")).toBeLessThanOrEqual(200);
      expect(dir).not.toContain("\uFFFD");
      expectLog(path.join(logs, dir ?? "", "api.log"));
    });
  });

  describe("that muxa cannot write", () => {
    const createUnwritable = () => {
      const cwd = createRootDir();
      fs.mkdirSync(path.join(cwd, ".muxa"));
      fs.writeFileSync(path.join(cwd, ".muxa", "logs"), "a file where the directory goes");
      return cwd;
    };
    const start = () => runInTerminal(["-c", "echo hi", "api"], { cwd: createUnwritable() });
    const question =
      /Warning: muxa cannot write log files in \.muxa\/logs: E\w+[\s\S]*Continue without log files\? \(y\/N\) /;

    it("make muxa ask, and a yes starts the processes without log files", async () => {
      const run = start();
      await run.waitFor(question);
      run.type("y");
      await run.waitFor(/api\s+DOWN(?! \()/);
      expect(await quit(run)).toBe(0);
    });

    it("make muxa ask, and Enter stops it with exit code 1", async () => {
      const run = start();
      await run.waitFor(question);
      run.type("\r");
      expect(await run.exited()).toBe(1);
      expect(run.output()).not.toContain("DOWN");
    });

    it("leave the files that muxa can write without a start line", async () => {
      const cwd = createRootDir();
      fs.mkdirSync(path.join(logDir(cwd), "web.log"), { recursive: true });
      fs.writeFileSync(path.join(logDir(cwd), "api.log"), "earlier\n");
      const run = runInTerminal(["-c", "echo hi", "api", "-c", "echo hi", "web"], { cwd });
      await run.waitFor(/Continue without log files\?/);
      run.type("n");
      expect(await run.exited()).toBe(1);
      expect(readLog(cwd, "api.log")).toBe("earlier\n");
    });

    it("bring only a warning when muxa has no terminal on its input", async () => {
      const env: NodeJS.ProcessEnv = { ...process.env, MUXA_DEBUG: "1" };
      delete env.MUXA_TEST_MODE;
      delete env.MUXA_RUNNING;
      const proc = spawn(muxaRuntime, [muxaPath, "-c", "echo hi", "api"], {
        cwd: createUnwritable(),
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const timer = setTimeout(() => proc.kill("SIGKILL"), 2000);
      const stderr = await streamText(proc.stderr);
      clearTimeout(timer);
      expect(stderr).toContain("Warning: muxa cannot write log files in .muxa/logs: ");
      expect(stderr).toMatch(/Executing: dekit '-C' '[^']*' 'up'/);
      expect(await streamText(proc.stdout)).not.toContain("Continue without log files?");
    });
  });
});
