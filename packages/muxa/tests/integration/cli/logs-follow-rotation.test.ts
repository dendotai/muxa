import * as fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { type FollowRun, followLogs } from "@tests/helpers/follow-runner";
import {
  asPrinted,
  FILLER,
  NEXT_LOOK_MS,
  project,
  rotate,
  START_1,
} from "@tests/helpers/logs-follow";
import { afterEach, describe, expect, it } from "vitest";

afterEach(deleteCreatedDirs);

describe("CLI > muxa logs -f", () => {
  describe("prints each line once across", () => {
    const follow = async (
      change: (
        log: string,
        append: (text: string | Buffer) => void,
        run: FollowRun,
      ) => Promise<void> | void,
      files: Record<string, string> = { "web.log": `${START_1}1\r\n` },
    ) => {
      const { cwd, log, append } = project(files);
      const run = followLogs(["web", "-f"], cwd, { debug: true });
      await run.waitFor("1\n");
      await change(log, append, run);
      append("last\r\n");
      await run.waitFor("last\n");
      await run.interrupt();
      return run.output();
    };

    it("a rotation that comes before muxa read the last lines", async () => {
      const output = await follow(async (log, append) => {
        append("2\r\nthr");
        await rotate(log, "ee\r\n4\r\n");
        append("5\r\n");
      });
      expect(output).toBe(`${START_1}1\n2\nthree\n4\n5\nlast\n`);
    });

    it("a rotation that muxa looks at while it runs", async () => {
      const output = await follow(async (log, append) => {
        append("2\r\n");
        await rotate(log, "3\r\n", NEXT_LOOK_MS);
        await sleep(NEXT_LOOK_MS);
        append("4\r\n");
      });
      expect(output).toBe(`${START_1}1\n2\n3\n4\nlast\n`);
    });

    it("a rotation after which the log file is as long as before", async () => {
      const output = await follow(async (log, append) => {
        await rotate(log);
        append(`${"x".repeat(START_1.length + 10)}\r\n`);
      });
      expect(output).toBe(`${START_1}1\n${"x".repeat(START_1.length + 10)}\nlast\n`);
    });

    it("rotations of equal lines", async () => {
      const output = await follow(
        async (log, append, run) => {
          for (let i = 1; i <= 2; i++) {
            append("1\r\n".repeat(10));
            await rotate(log);
            append("1\r\n".repeat(5));
            await run.waitFor("1\n".repeat(10 + 15 * i));
          }
        },
        { "web.log": "1\r\n".repeat(10) },
      );
      expect(output).toBe(`${"1\n".repeat(40)}last\n`);
    });

    it("a rotation of an empty log file that was filled meanwhile", async () => {
      const output = await follow(
        async (log, append) => {
          append("2\r\n3\r\n");
          await rotate(log);
          append("4\r\n");
        },
        { "web.log.1": "1\r\n", "web.log": "" },
      );
      expect(output).toBe("1\n2\n3\n4\nlast\n");
    });

    it("many rotations", async () => {
      const COUNT = 8;
      // A rotation before muxa looks at the last one deletes its `.log.1` file and lines
      const output = await follow(async (log, append, run) => {
        for (let i = 2; i <= COUNT; i++) {
          append(`${i}\r\n`);
          await rotate(log, `${i} and a half\r\n`);
          await run.waitFor(`${i} and a half\n`);
        }
      });
      const lines = Array.from({ length: COUNT - 1 }, (_, i) => `${i + 2}\n${i + 2} and a half\n`);
      expect(output).toBe(`${START_1}1\n${lines.join("")}last\n`);
    });

    it("a rotation that loses lines after muxa printed them", async () => {
      const lost = "lost\r\n".repeat(50);
      const output = await follow(async (log, append, run) => {
        append("2\r\n");
        await rotate(log, "3\r\n", () => run.waitFor(asPrinted(lost)), lost);
        await sleep(NEXT_LOOK_MS);
        append("4\r\n");
      });
      expect(output).toBe(`${START_1}1\n2\n3\n${asPrinted(lost)}4\nlast\n`);
    });

    it("a rotation while muxa is stopped", async () => {
      const output = await follow(async (log, append, run) => {
        run.pause();
        append("2\r\n");
        await rotate(log, "3\r\n");
        append("4\r\n".repeat(100));
        run.resume();
      });
      expect(output).toBe(`${START_1}1\n2\n3\n${"4\n".repeat(100)}last\n`);
    });

    it("two rotations while muxa is stopped, without the lines that the first one left", async () => {
      const output = await follow(async (log, append, run) => {
        run.pause();
        append("2\r\n");
        await rotate(log);
        append("3\r\n".repeat(100));
        await rotate(log);
        append("4\r\n");
        run.resume();
      });
      expect(output).toBe(`${START_1}1\n${"3\n".repeat(100)}4\nlast\n`);
    });

    it("rotations while its reader stops reading", async () => {
      const output = await follow(async (log, append, run) => {
        run.stopReading();
        append(FILLER);
        // muxa writes until the pipe is full, and waits for its reader
        await sleep(NEXT_LOOK_MS);
        append("2\r\n");
        await rotate(log);
        // muxa prints nothing while its reader stops, so the test waits for its debug line
        await run.waitForError("rotation 1 found");
        append("3\r\n");
        await rotate(log);
        await run.waitForError("rotation 2 found");
        append("4\r\n");
        await rotate(log);
        await run.waitForError("rotation 3 found");
        run.readAgain();
      });
      expect(output).toBe(`${START_1}1\n${asPrinted(FILLER)}2\n3\n4\nlast\n`);
    });

    it("rotations while its reader stops reading the current run", async () => {
      const { cwd, log, append } = project({ "web.log": `${START_1}${FILLER}` });
      const run = followLogs(["web", "-f"], cwd, { debug: true });
      run.stopReading();
      // A rotation before muxa opens the log would skip the current run
      await run.waitForUnread();
      await sleep(NEXT_LOOK_MS);
      append("1\r\n");
      await rotate(log);
      await run.waitForError("rotation 1 found");
      append("2\r\n");
      await rotate(log);
      await run.waitForError("rotation 2 found");
      append("3\r\n");
      run.readAgain();
      await run.waitFor("3\n", 10_000);
      await run.interrupt();
      expect(run.output()).toBe(`${START_1}${asPrinted(FILLER)}1\n2\n3\n`);
    });

    it("an emptied log file that is soon longer than before", async () => {
      const output = await follow((log, append, run) => {
        run.pause();
        fs.truncateSync(log);
        append("2\r\n".repeat(100));
        run.resume();
      });
      expect(output).toBe(`${START_1}1\n${"2\n".repeat(100)}last\n`);
    });

    it("a rotation that muxa starts in", async () => {
      const { cwd, log, append } = project({ "web.log": "1\r\n2\r\n", "web.log.1": "0\r\n" });
      const rotation = rotate(log, "", 600);
      const run = followLogs(["web", "-f"], cwd);
      await rotation;
      append("3\r\n");
      await run.waitFor("3\n");
      await run.interrupt();
      expect(run.output()).toBe("1\n2\n3\n");
    });

    it("a log that has only its older part left", async () => {
      const output = await follow(() => sleep(NEXT_LOOK_MS), { "web.log.1": "1\r\n" });
      expect(output).toBe("1\nlast\n");
    });

    it("an emptied log file beside an older one", async () => {
      const output = await follow(
        async (log, append) => {
          fs.truncateSync(log);
          await sleep(NEXT_LOOK_MS);
          append("2\r\n");
        },
        { "web.log.1": "0\r\n", "web.log": "1\r\n" },
      );
      expect(output).toBe("0\n1\n2\nlast\n");
    });

    it("log files that are deleted", async () => {
      const output = await follow(
        async (log, append) => {
          fs.rmSync(log);
          fs.rmSync(`${log}.1`);
          await sleep(NEXT_LOOK_MS);
          append("2\r\n");
        },
        { "web.log.1": "0\r\n", "web.log": "1\r\n" },
      );
      expect(output).toBe("0\n1\n2\nlast\n");
    });
  });
});
