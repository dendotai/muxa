import * as fs from "node:fs";
import * as path from "node:path";
import { logDir, printLog, readLog, readLogs, startLine } from "@tests/helpers/dekit-session";
import { createRootFolder, deleteCreatedFolders } from "@tests/helpers/fixture-helpers";
import { quit, runInTerminal } from "@tests/helpers/terminal-runner";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(deleteCreatedFolders);

// Each run starts dekit and waits for its screen, which takes longer than a test-mode run
vi.setConfig({ testTimeout: 15000 });

describe("log files of a dekit session", () => {
  it("are beside a processes.json with the name and the log file of each process", async () => {
    const cwd = createRootFolder();
    for (const [args, processes] of [
      [
        ["-c", "echo hi", "backend:dev", "-c", "echo hi,; echo"],
        [
          { name: "backend:dev", file: "backend_dev.log" },
          { name: "echo hi,; echo", file: "echo_hi___echo.log" },
        ],
      ],
      [["echo 1; echo"], [{ name: "echo 1; echo", file: "echo_1__echo.log" }]],
    ] as const) {
      const run = runInTerminal([...args], { cwd });
      await run.waitFor(new RegExp(`(DOWN(?! \\()[\\s\\S]*){${processes.length}}`));
      expect(await quit(run)).toBe(0);
      expect(JSON.parse(readLog(cwd, "processes.json")).slice(0, processes.length)).toEqual([
        ...processes,
      ]);
    }
  });

  it("hold a process's output and start line in one file, whatever its tab name", async () => {
    const cwd = createRootFolder();
    const names = ["backend:dev", "a b", "a/b", "web", ".dots.", "...", "é🙂", "server.log"];
    const run = runInTerminal(
      names.flatMap((name, i) => ["-c", `echo output-${i}`, name]),
      { cwd },
    );
    await run.waitFor(new RegExp(`(DOWN(?! \\()[\\s\\S]*){${names.length}}`));
    expect(await quit(run)).toBe(0);

    const { "a_b.log": spaced, ...logs } = readLogs(cwd);
    expect(spaced).toBe("start output-1\r\n");
    const slashed = Object.keys(logs).find((file) => /^a_b-[a-z0-9]{3}\.log$/.test(file)) ?? "";
    expect(logs).toEqual({
      "backend_dev.log": "start output-0\r\n",
      [slashed]: "start output-2\r\n",
      "web.log": "start output-3\r\n",
      "dots.log": "start output-4\r\n",
      "task.log": "start output-5\r\n",
      "__.log": "start output-6\r\n",
      "server.log": "start output-7\r\n",
    });
    for (const [i, name] of names.entries()) {
      expect(await printLog(cwd, name)).toBe(`start output-${i}\n`);
    }
    expect(await printLog(cwd, "a:b")).toContain("Error: No log file for 'a:b' in .muxa/logs\n");
  });

  it("are named by the command in basic mode, also for a repeated or a long command", async () => {
    const cwd = createRootFolder();
    const long = `echo long,${"x".repeat(300)}`;
    const run = runInTerminal(["echo same", "echo same", long], { cwd });
    await run.waitFor(/(DOWN(?! \()[\s\S]*){3}/);
    expect(await quit(run)).toBe(0);

    expect(readLogs(cwd)).toEqual({
      "echo_same.log": "start same\r\n",
      "echo_same__2_.log": "start same\r\n",
      [`echo_long_${"x".repeat(190)}.log`]: `start long,${"x".repeat(300)}\r\n`,
    });
  });

  it("print by the command, as written, of a process with no name", async () => {
    const cwd = createRootFolder();
    const commands = ["echo one,two", "echo a; echo b", `echo ${"x".repeat(300)}`];
    const outputs = ["one,two", "a\nb", "x".repeat(300)];
    const runs = [commands.slice(0, 2), commands, ["-c", "echo hi", "api"]];
    for (const [i, args] of runs.entries()) {
      const advanced = i === 2 ? [...args, ...commands.flatMap((c) => ["-c", c])] : args;
      const run = runInTerminal(advanced, { cwd });
      await run.waitFor(new RegExp(`(DOWN(?! \\()[\\s\\S]*){${i === 2 ? 4 : args.length}}`));
      expect(await quit(run)).toBe(0);
      for (const [j, command] of commands.entries()) {
        if (i > 0 || j < 2) expect(await printLog(cwd, command)).toBe(`start ${outputs[j]}\n`);
      }
    }
  });

  it("print by a duplicate name only with the number from the process list", async () => {
    const cwd = createRootFolder();
    const run = runInTerminal(["echo same", "echo same"], { cwd });
    await run.waitFor(/(DOWN(?! \()[\s\S]*){2}/);
    expect(await quit(run)).toBe(0);
    expect(await printLog(cwd, "echo same")).toBe(
      "Error: 2 processes are named 'echo same'. Start each with its own name.\n",
    );
    expect(await printLog(cwd, "echo same (2)")).toBe("start same\n");
  });

  it("are separate for names that would give one log file, and the same at each start", async () => {
    const cwd = createRootFolder();
    const names = [".web", "web", "web.log"];
    if (process.platform === "darwin") names.push("Web");
    const files = new Set<string>();
    for (const order of [names, [...names].reverse()]) {
      const run = runInTerminal(
        order.flatMap((name) => ["-c", `echo output-of-${name}`, name]),
        { cwd },
      );
      await run.waitFor(new RegExp(`(DOWN(?! \\()[\\s\\S]*){${names.length}}`));
      expect(await quit(run)).toBe(0);

      for (const { name, file } of JSON.parse(readLog(cwd, "processes.json"))) {
        expect(readLog(cwd, file).replace(startLine, "start ")).toMatch(
          new RegExp(`start output-of-${name.replaceAll(".", "\\.")}\\r\\n$`),
        );
        expect(await printLog(cwd, name)).toBe(`start output-of-${name}\n`);
        // The process list shows the name as typed, whatever its log file
        expect(run.output()).toContain(name);
        if (name.toLowerCase() !== "web") files.add(file);
      }
    }
    expect([...files]).toEqual([
      expect.stringMatching(/^web-[a-z0-9]{3}\.log$/),
      expect.stringMatching(/^web\.log-[a-z0-9]{3}\.log$/),
    ]);

    const run = runInTerminal(["-c", "echo hi", "api"], { cwd });
    await run.waitFor(/api\s+DOWN(?! \()/);
    expect(await quit(run)).toBe(0);
    expect(await printLog(cwd, ".web")).toBe("start output-of-.web\n");
  });

  it("are separate for a name that equals the number dekit adds", async () => {
    const cwd = createRootFolder();
    const run = runInTerminal(["-c", "echo 1", "-c", "echo 1", "-c", "echo 2", ".echo_1__2_"], {
      cwd,
    });
    await run.waitFor(/(DOWN(?! \()[\s\S]*){3}/);
    expect(await quit(run)).toBe(0);
    expect(await printLog(cwd, "echo 1 (2)")).toBe("start 1\n");
    expect(await printLog(cwd, ".echo_1__2_")).toBe("start 2\n");
  });

  it("stay in processes.json while they exist and no later process takes them", async () => {
    const cwd = createRootFolder();
    const start = async (names: string[]) => {
      const run = runInTerminal(
        names.flatMap((name) => ["-c", `echo from-${name}`, name]),
        { cwd },
      );
      await run.waitFor(new RegExp(`(DOWN(?! \\()[\\s\\S]*){${names.length}}`));
      expect(await quit(run)).toBe(0);
    };
    const processes = () => JSON.parse(readLog(cwd, "processes.json"));
    await start(["a b", "web", "gone"]);
    fs.rmSync(path.join(logDir(cwd), "gone.log"));
    await start(["api", ".web"]);
    expect(processes()).toEqual([
      { name: "api", file: "api.log" },
      { name: ".web", file: "web.log" },
      { name: "a b", file: "a_b.log" },
    ]);
    expect(await printLog(cwd, "a b")).toBe("start from-a b\n");
    expect(await printLog(cwd, "a/b")).toBe(
      "Error: No log file for 'a/b' in .muxa/logs\nAvailable processes: api, .web, a b\n",
    );
    await start(["a/b"]);
    expect(processes()[0]).toEqual({ name: "a/b", file: "a_b.log" });
    expect(processes()).toHaveLength(3);
  });

  it("print for a process that only an earlier run started", async () => {
    const cwd = createRootFolder();
    for (const name of ["web", "api"]) {
      const run = runInTerminal(["-c", `echo from-${name}`, name], { cwd });
      await run.waitFor(/DOWN(?! \()/);
      expect(await quit(run)).toBe(0);
    }
    expect(await printLog(cwd, "web")).toBe("start from-web\n");
    expect(await printLog(cwd, "wbe")).toContain("Available processes: api, web\n");
  });
});
