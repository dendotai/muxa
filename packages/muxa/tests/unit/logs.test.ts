import { setTimeout as sleep } from "node:timers/promises";
import { recordedContext } from "@tests/helpers/command-context";
import { deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { NEXT_LOOK_MS, project, rotate, START_1, START_2 } from "@tests/helpers/logs-follow";
import { waitUntil } from "@tests/helpers/wait-until";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type LogOutput, printLog, UNFINISHED_LINE_MS } from "@/logs";

afterEach(() => {
  vi.useRealTimers();
  deleteCreatedDirs();
});

/** A reader of the output that keeps the text; `close` ends a follow, as a reader that closes the pipe */
function reader({ colors = false } = {}) {
  let text = "";
  let closed = false;
  const stdout: LogOutput = {
    colors,
    write: async (more) => {
      text += more;
    },
    exitCode: () => (closed ? 0 : undefined),
    watchReader: () => () => {},
  };
  return { stdout, text: () => text, close: () => (closed = true) };
}

/** The text and the context lines of `muxa logs web` over a log that holds `text` */
async function printed(text: string, { colors = false } = {}) {
  const { cwd } = project({ "web.log": text });
  const context = recordedContext(cwd);
  const out = reader({ colors });
  const code = await printLog({ ...context, stdout: out.stdout }, "web");
  return { code, text: out.text(), lines: context.lines };
}

/** Starts `muxa logs web -f` over a log that holds `text` */
function follow(text: string) {
  const { cwd, append } = project({ "web.log": text });
  const context = recordedContext(cwd);
  const out = reader();
  const done = printLog({ ...context, stdout: out.stdout }, "web", true);
  return {
    append,
    lines: context.lines,
    text: out.text,
    printed: (what: string) =>
      waitUntil(() => out.text() === what, `it printed ${JSON.stringify(what)}`),
    /** The exit code once the reader closes */
    stop: () => {
      out.close();
      return done;
    },
  };
}

describe("muxa logs", () => {
  it("prints plain text when its output is not a terminal", async () => {
    const log = "\x1b[31mred\x1b[0m \x1b[38;5;1m256\x1b[0m\r\n\x1b[2J\x1b[H\x1b]0;title\x07end\r\n";
    expect(await printed(log)).toEqual({ code: 0, text: "red 256\nend\n", lines: [] });
  });

  it("keeps colors, and no other escape sequence, when its output is a terminal", async () => {
    const log = "\x1b[31mred\x1b[0m\x1b[2J\x1b[H\x1b]0;title\x07\x1b[38;5;1m256\x1b[0m\r\n";
    expect((await printed(log, { colors: true })).text).toBe(
      "\x1b[31mred\x1b[0m\x1b[38;5;1m256\x1b[0m\n",
    );
  });

  const ESCAPES: [label: string, code: string][] = [
    ["a title", "\x1b]0;npm run dev\x07"],
    ["a title that ends with ST", "\x1b]2;npm run dev\x1b\\"],
    ["a link", "\x1b]8;;http://a.b/c d\x1b\\"],
    ["a device control string", "\x1bP+q544e\x1b\\"],
    ["a private mode", "\x1b[?2004h"],
    ["a key mode", "\x1b[>4;1m"],
    ["a soft reset", "\x1b[!p"],
    ["a cursor shape", "\x1b[0 q"],
    ["a saved cursor", "\x1b7"],
    ["a full reset", "\x1bc"],
    ["a character set", "\x1b(B"],
    ["a bell and a shift", "\x07\x0e"],
  ];
  it.each(ESCAPES)("drops %s and no text, in a pipe and in a terminal", async (_, code) => {
    const log = `${code}save\t${code}text\r\n`;
    expect((await printed(log)).text).toBe("save\ttext\n");
    expect((await printed(log, { colors: true })).text).toBe("save\ttext\n");
  });

  it("keeps the text after a title that never ends", async () => {
    expect((await printed("\x1b]0;title\r\n")).text).toBe("0;title\n");
  });

  it("shows the last state of each progress line", async () => {
    const log = "10%\r50%\r100%\r\n\r1/2\r2/2\r\nspin\r\x1b[Kdone\n\r\nmid 1\rmid 2\r";
    expect((await printed(log)).text).toBe("100%\n2/2\ndone\n\nmid 2\n");
  });

  it("keeps the color of a progress line that sets it only once", async () => {
    const log = "\x1b[1m\x1b[0m\x1b[32m10%\r20%\x1b[0m\r\n";
    expect((await printed(log, { colors: true })).text).toBe("\x1b[0m\x1b[32m20%\x1b[0m\n");
  });

  it("shows the last state of a progress line that rewrites itself with escape sequences", async () => {
    const log = [
      "100%\r\x1b[?25h", // Shows the cursor
      "50%\x1b[2K\r", // Erases the line
      "-\x1b[1G\x1b[0K|\x1b[1G\x1b[0Kready", // The spinner of npm
      "-\x1b[1G\x1b[0K",
      "end",
    ]
      .map((line) => `${line}\r\n`)
      .join("");
    expect((await printed(log)).text).toBe("100%\n\nready\n\nend\n");
  });

  it("finds the start line and keeps every character of a long log", async () => {
    const line = `${"é🙂".repeat(20)}\r\n`;
    const { text } = await printed(`${START_1}old\r\n${START_2}${line.repeat(5000)}`);
    expect(text).toBe(START_2 + line.replaceAll("\r", "").repeat(5000));
  });

  it("ends with the exit code of a reader that is gone", async () => {
    const { cwd } = project({ "web.log": "1\r\n2\r\n" });
    const stdout = { ...reader().stdout, exitCode: () => 1 };
    expect(await printLog({ ...recordedContext(cwd), stdout }, "web")).toBe(1);
  });
});

describe("muxa logs -f", () => {
  it("prints plain text, with a color code and a character split between two looks", async () => {
    const run = follow(START_1);
    await run.printed(START_1);
    run.append("\x1b[31mre");
    await sleep(NEXT_LOOK_MS);
    run.append("d\x1b[0m\x1b[2J é");
    run.append(Buffer.from("é").subarray(0, 1));
    await sleep(NEXT_LOOK_MS);
    run.append(Buffer.from("é").subarray(1));
    run.append("\r\n");
    await run.printed(`${START_1}red éé\n`);
    expect(await run.stop()).toBe(0);
  });

  it("shows only the last state of a progress line", async () => {
    const run = follow(START_1);
    await run.printed(START_1);
    for (const state of ["10%", "\r50%", "\r100%"]) {
      run.append(state);
      await sleep(NEXT_LOOK_MS);
    }
    run.append("\r\nend\r\n");
    await run.printed(`${START_1}100%\nend\n`);
    expect(await run.stop()).toBe(0);
  });

  it("shows a line with no end after a while, and then what comes after it", async () => {
    // A clock that runs, so `printed` still times out, and that the test moves past muxa's wait
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    const run = follow(`${START_1}Overwrite? `);
    await run.printed(START_1);
    await sleep(NEXT_LOOK_MS);
    expect(run.text()).toBe(START_1);
    vi.setSystemTime(Date.now() + UNFINISHED_LINE_MS);
    await run.printed(`${START_1}Overwrite? `);
    run.append("yes\r\n10%");
    // After muxa read the new bytes, which start its wait again
    await run.printed(`${START_1}Overwrite? yes\n`);
    vi.setSystemTime(Date.now() + UNFINISHED_LINE_MS);
    await run.printed(`${START_1}Overwrite? yes\n10%`);
    run.append("\r20%\r\n");
    await run.printed(`${START_1}Overwrite? yes\n10%\n20%\n`);
    expect(await run.stop()).toBe(0);
  });

  it("shows nothing for a line that holds only codes of a terminal", async () => {
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    const run = follow(`${START_1}\x1b[?25l`);
    await run.printed(START_1);
    vi.setSystemTime(Date.now() + UNFINISHED_LINE_MS);
    await sleep(NEXT_LOOK_MS);
    expect(run.text()).toBe(START_1);
    expect(await run.stop()).toBe(0);
  });

  it("says how much output it dropped while the reader stopped", async () => {
    const { cwd, log, append } = project(
      { "web.log": START_1 },
      { logs: { maxSizePerProcess: "1KB" } },
    );
    const context = recordedContext(cwd);
    const out = reader();
    let isStopped = false;
    let goOn = () => {};
    const readsOn = new Promise<void>((resolve) => {
      goOn = resolve;
    });
    const stdout: LogOutput = {
      ...out.stdout,
      async write(text) {
        isStopped = true;
        await readsOn;
        await out.stdout.write(text);
      },
    };
    const done = printLog({ ...context, stdout }, "web", true);
    await waitUntil(() => isStopped, "the reader stopped");

    // The limit always keeps the last rotated file
    for (const [dropped, digit] of ["1", "2", "3"].entries()) {
      append(`${digit.repeat(1023)}\n`);
      await rotate(log);
      await sleep(NEXT_LOOK_MS);
      await waitUntil(() => context.lines.length === dropped, `it dropped ${dropped}`);
    }
    expect(context.lines).toEqual(
      Array(2).fill("error: muxa: 1.0 KB of web's output was lost while the reader stopped"),
    );
    goOn();
    await waitUntil(() => out.text() === `${START_1}${"3".repeat(1023)}\n`, "it printed the last");
    out.close();
    expect(await done).toBe(0);
  });

  it("goes on at the start of another run", async () => {
    const run = follow(`${START_1}1\r\n`);
    await run.printed(`${START_1}1\n`);
    run.append(`${START_2}2\r\n`);
    await run.printed(`${START_1}1\n${START_2}2\n`);
    expect(await run.stop()).toBe(0);
  });

  it("goes on when the log is empty", async () => {
    const run = follow("");
    await waitUntil(() => run.lines.length > 0, "it said the log is empty");
    run.append("1\r\n");
    await run.printed("1\n");
    expect(await run.stop()).toBe(0);
    expect(run.lines).toEqual([
      "error: The log of 'web' is empty. muxa empties logs to keep them under logs.maxSizeTotal.",
    ]);
  });
});
