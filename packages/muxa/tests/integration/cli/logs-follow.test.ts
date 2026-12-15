import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import type { Readable } from "node:stream";
import { text as streamText } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { muxaPath, muxaRuntime } from "@tests/helpers/constants";
import { deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { followLogs } from "@tests/helpers/follow-runner";
import {
  asPrinted,
  FILLER,
  NEXT_LOOK_MS,
  project,
  rotate,
  START_1,
  START_2,
} from "@tests/helpers/logs-follow";
import { runMuxa } from "@tests/helpers/muxa-runner";
import { runInTerminal } from "@tests/helpers/terminal-runner";
import { afterEach, describe, expect, it } from "vitest";

afterEach(deleteCreatedDirs);

describe("CLI > muxa logs -f", () => {
  it.each([[["web", "-f"]], [["-f", "web"]], [["web", "--follow"]], [["--follow", "web"]]])(
    "prints the current run and then each new line: muxa logs %p",
    async (args) => {
      const { cwd, append } = project({ "web.log": `${START_1}old\r\n${START_2}1\r\n` });
      const run = followLogs(args, cwd);
      await run.waitFor("1\n");
      append("2\r\n3\r\n");
      await run.waitFor("3\n");
      append("4\r\n");
      await run.waitFor("4\n");
      expect(run.running()).toBe(true);
      await run.interrupt();
      expect(run.output()).toBe(`${START_2}1\n2\n3\n4\n`);
      expect(await run.errors()).toBe("");
    },
  );

  it("needs a process", async () => {
    const result = await runMuxa(["logs", "-f"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe(
      "Error: muxa logs needs a process name. To run a program named logs, use: muxa -c logs\n",
    );
  });

  it.each(["restart", "stop", "start"])("is no option of %s", async (verb) => {
    const result = await runMuxa([verb, "web", "-f"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe("Error: Unknown option '-f'\n");
  });

  it("keeps colors in a terminal, and stops at Ctrl-C", async () => {
    const { cwd, append } = project({ "web.log": "1\r\n" });
    const run = runInTerminal(["logs", "web", "-f"], { cwd });
    await run.waitFor(/1/);
    append("\x1b[31mred\x1b[0m\x1b[2J\r\n");
    await run.waitFor(/red/);
    run.type("\x03");
    await run.exited();
    expect(run.rawOutput()).toBe("1\r\n\x1b[31mred\x1b[0m\r\n^C");
  });

  it("keeps the rotated files of a stopped reader up to logs.maxSizePerProcess", async () => {
    const { cwd, log, append } = project(
      { "web.log": `${START_1}1\r\n` },
      { logs: { maxSizePerProcess: "600KB" } },
    );
    const KEPT = `${"k".repeat(98)}\r\n`.repeat(4000);
    const run = followLogs(["web", "-f"], cwd, { debug: true });
    await run.waitFor("1\n");
    run.stopReading();
    append(FILLER);
    // muxa writes until the pipe is full, and waits for its reader
    await run.waitForUnread();
    await sleep(NEXT_LOOK_MS);
    await rotate(log);
    await run.waitForError("rotation 1 found");
    append(KEPT);
    await rotate(log);
    await run.waitForError("rotation 2 found");
    append("2\r\n");
    run.readAgain();
    await run.waitFor("2\n", 10_000);
    await run.interrupt();
    const output = run.output();
    expect(output.endsWith(`${asPrinted(KEPT)}2\n`)).toBe(true);
    expect(output).not.toContain(asPrinted(FILLER));
    const errors = (await run.errors()).replace(/^\[muxa debug\].*\n/gm, "");
    expect(errors).toMatch(
      /^muxa: \d+\.\d KB of web's output was lost while the reader stopped\n$/,
    );
  });

  it("stops without an error when its reader closes the pipe", async () => {
    const { cwd, append } = project({ "web.log": "1\r\n" });
    const proc = spawn(
      "sh",
      ["-c", `"$0" "$1" logs web -f | head -1; echo done`, muxaRuntime, muxaPath],
      { cwd, stdio: ["ignore", "pipe", "pipe"] },
    );
    const timer = setInterval(() => append("2\r\n"), 100);
    const output = await streamText(proc.stdout);
    clearInterval(timer);
    expect(output).toBe("1\ndone\n");
    expect(await streamText(proc.stderr)).toBe("");
  });

  describe("stops soon after its reader closes, when the process writes nothing more", () => {
    /** The time from the first output to the exit of `proc`, or `undefined` when it runs on */
    async function msToExit(proc: ChildProcess): Promise<number | undefined> {
      const firstOutputAt = await once(proc.stdout as Readable, "data").then(() => Date.now());
      const exited = await Promise.race([
        once(proc, "exit").then(() => true),
        sleep(3000).then(() => false),
      ]);
      return exited ? Date.now() - firstOutputAt : undefined;
    }

    it.each([
      { name: "such as head", writer: undefined, log: "1\r\n", reader: "head -1" },
      {
        name: "while another program writes to /dev/null",
        writer: "while :; do echo x > /dev/null; sleep 0.05; done",
        log: "1\r\n",
        reader: "head -1",
      },
      {
        name: "before muxa printed the current run",
        writer: undefined,
        log: FILLER,
        reader: "head -1",
      },
      {
        // Open until muxa looked at least once at no log file
        name: "after the log file was deleted",
        writer: undefined,
        log: "1\r\n",
        reader: "{ head -1; rm .muxa/logs/web.log; sleep 0.3; }",
      },
    ])("a pipe, $name", async ({ writer, log, reader }) => {
      const background = writer ? spawn("sh", ["-c", writer], { stdio: "ignore" }) : undefined;
      try {
        const { cwd } = project({ "web.log": log });
        // In its own process group, so the test can kill a muxa that does not stop, with its shell
        const proc = spawn(
          "sh",
          [
            "-c",
            `{ "$0" "$1" logs web -f; echo "muxa exit $?" >&2; } | ${reader}`,
            muxaRuntime,
            muxaPath,
          ],
          { cwd, stdio: ["ignore", "pipe", "pipe"], detached: true },
        );
        const stderr = streamText(proc.stderr);
        // `head` exits once it printed its line
        const ms = await msToExit(proc);
        if (ms === undefined) process.kill(-(proc.pid as number), "SIGKILL");
        expect(ms).toBeLessThan(1000);
        expect(await stderr).toBe("muxa exit 0\n");
      } finally {
        background?.kill();
      }
    });

    it("a socket, as a program that starts muxa from Node gets", async () => {
      const { cwd } = project({ "web.log": "1\r\n" });
      const proc = spawn(muxaRuntime, [muxaPath, "logs", "web", "-f"], {
        cwd,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const stderr = streamText(proc.stderr);
      void once(proc.stdout, "data").then(() => proc.stdout.destroy());
      const ms = await msToExit(proc);
      if (ms === undefined) proc.kill("SIGKILL");
      expect(ms).toBeLessThan(1000);
      expect(proc.exitCode).toBe(0);
      expect(await stderr).toBe("");
    });
  });
});
