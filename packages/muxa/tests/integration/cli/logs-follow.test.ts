import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import type { Readable } from "node:stream";
import { text as streamText } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { muxaPath, muxaRuntime } from "@tests/helpers/constants";
import { deleteCreatedFolders } from "@tests/helpers/fixture-helpers";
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

afterEach(deleteCreatedFolders);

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

  it("prints plain text when its output is not a terminal", async () => {
    const { cwd, append } = project({ "web.log": START_1 });
    const run = followLogs(["web", "-f"], cwd);
    await run.waitFor(START_1);
    append("\x1b[31mre");
    await sleep(NEXT_LOOK_MS);
    append("d\x1b[0m\x1b[2J é");
    // Between the two bytes of a character
    append(Buffer.from("é").subarray(0, 1));
    await sleep(NEXT_LOOK_MS);
    append(Buffer.from("é").subarray(1));
    append("\r\n");
    await run.waitFor("\n", 5000);
    await run.waitFor("red éé\n");
    await run.interrupt();
    expect(run.output()).toBe(`${START_1}red éé\n`);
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

  it("shows only the last state of a progress line", async () => {
    const { cwd, append } = project({ "web.log": START_1 });
    const run = followLogs(["web", "-f"], cwd);
    await run.waitFor(START_1);
    for (const state of ["10%", "\r50%", "\r100%", "\r\nend\r\n"]) {
      append(state);
      await sleep(NEXT_LOOK_MS);
    }
    await run.waitFor("end\n");
    await run.interrupt();
    expect(run.output()).toBe(`${START_1}100%\nend\n`);
  });

  it("shows a line with no end after a while, and then what comes after it", async () => {
    const { cwd, append } = project({ "web.log": `${START_1}Overwrite? ` });
    const run = followLogs(["web", "-f"], cwd);
    await run.waitFor("Overwrite? ");
    expect(run.output()).toBe(`${START_1}Overwrite? `);
    append("yes\r\n10%");
    await run.waitFor("\n10%");
    append("\r20%\r\n");
    await run.waitFor("\n20%\n");
    await run.interrupt();
    expect(run.output()).toBe(`${START_1}Overwrite? yes\n10%\n20%\n`);
  });

  it("goes on at the start of another run", async () => {
    const { cwd, append } = project({ "web.log": `${START_1}1\r\n` });
    const run = followLogs(["web", "-f"], cwd);
    await run.waitFor("1\n");
    append(`${START_2}2\r\n`);
    await run.waitFor("2\n");
    await run.interrupt();
    expect(run.output()).toBe(`${START_1}1\n${START_2}2\n`);
  });

  it("goes on when the log is empty", async () => {
    const { cwd, append } = project({ "web.log": "" });
    const run = followLogs(["web", "-f"], cwd);
    await run.waitForError("The log of 'web' is empty.");
    append("1\r\n");
    await run.waitFor("1\n");
    await run.interrupt();
    expect(run.output()).toBe("1\n");
  });

  it("keeps the rotated files of a stopped reader up to logs.maxSizePerProcess", async () => {
    const { cwd, log, append } = project(
      { "web.log": `${START_1}1\r\n` },
      { logs: { maxSizePerProcess: "600KB" } },
    );
    const KEPT = `${"k".repeat(98)}\r\n`.repeat(4000);
    const run = followLogs(["web", "-f"], cwd);
    await run.waitFor("1\n");
    run.stopReading();
    append(FILLER);
    await sleep(NEXT_LOOK_MS);
    await rotate(log);
    await sleep(NEXT_LOOK_MS);
    append(KEPT);
    await rotate(log);
    await sleep(NEXT_LOOK_MS);
    append("2\r\n");
    run.readAgain();
    await run.waitFor("2\n", 10_000);
    await run.interrupt();
    const output = run.output();
    expect(output.endsWith(`${asPrinted(KEPT)}2\n`)).toBe(true);
    expect(output).not.toContain(asPrinted(FILLER));
    expect(await run.errors()).toMatch(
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
      { name: "such as head", writer: undefined },
      {
        name: "while another program writes to /dev/null",
        writer: "while :; do echo x > /dev/null; sleep 0.05; done",
      },
    ])("a pipe, $name", async ({ writer }) => {
      const background = writer ? spawn("sh", ["-c", writer], { stdio: "ignore" }) : undefined;
      try {
        const { cwd } = project({ "web.log": "1\r\n" });
        // In its own process group, so the test can kill a muxa that does not stop, with its shell
        const proc = spawn(
          "sh",
          [
            "-c",
            `{ "$0" "$1" logs web -f; echo "muxa exit $?" >&2; } | head -1`,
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
