import * as fs from "node:fs";
import * as path from "node:path";
import { createTempDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newOutput, positionAt, type ReadPosition, RotatedFiles, rotationEnd } from "./follow";

let log: string;
let ends: (() => void)[] = [];

beforeEach(() => {
  log = path.join(createTempDir("muxa-follow"), "web.log");
});
afterEach(() => {
  for (const end of ends) end();
  ends = [];
  deleteCreatedDirs();
});

const write = (text: string) => fs.appendFileSync(log, text);
/** As muxad rotates the log file; `lost` comes after the last copy, so the older part lacks it */
const rotate = (lost = "") => {
  fs.rmSync(`${log}.1`, { force: true });
  fs.copyFileSync(log, `${log}.1.tmp`);
  fs.renameSync(`${log}.1.tmp`, `${log}.1`);
  write(lost);
  fs.truncateSync(log);
};
const endOf = (file: string): ReadPosition => {
  const fd = fs.openSync(file, "r");
  try {
    const { size } = fs.fstatSync(fd);
    return positionAt(size, { fd, start: 0, end: size });
  } finally {
    fs.closeSync(fd);
  }
};

/**
 * A follow from the end of the log file. `rotated.look()` finds a rotation at once, as its timer does each 100 ms.
 */
function follow(maxSize = Number.MAX_SAFE_INTEGER) {
  const lost: number[] = [];
  const older = fs.existsSync(`${log}.1`) ? fs.openSync(`${log}.1`, "r") : undefined;
  const rotated = new RotatedFiles(log, endOf(log), older, {
    maxSize,
    onLost: (size) => lost.push(size),
  });
  ends.push(() => rotated.close());
  const output = newOutput(log, rotated);
  /** One read, or an empty text when there is nothing new */
  const next = async () => (await output.next()).value.toString();
  return {
    rotated,
    lost,
    next,
    /** What it prints until it finds nothing new twice, once before and once after a rotation it waits for */
    async rest() {
      let text = "";
      for (let empty = 0; empty < 2; ) {
        const more = await next();
        text += more;
        empty = more === "" ? empty + 1 : 0;
      }
      return text;
    },
  };
}

describe("the output after a position", () => {
  it("has the rest of a rotated file, then of each later one, then the log file", async () => {
    write("old\n");
    const { rotated, next, rest } = follow();
    write("1\n");
    rotate();
    rotated.look();
    write("2\n");
    rotate();
    rotated.look();
    write("3\n");
    // With no wait between two rotated files
    expect([await next(), await next()]).toEqual(["1\n", "2\n"]);
    expect(await rest()).toBe("3\n");
  });

  it.each([
    ["1\n", "2\n", "3\n"],
    // The log file starts as the older of the two rotated files, which is no sign that its rotation still goes on
    ["1\n", "2\n", "1\n4\n"],
  ])(
    "has every line from the start of a log file that was empty: %j, %j, %j",
    async (first, second, last) => {
      write("");
      const { rotated, rest } = follow();
      for (const text of [first, second]) {
        write(text);
        rotate();
        rotated.look();
      }
      write(last);
      expect(await rest()).toBe(first + second + last);
    },
  );

  it("has the lines of each rotation of a follow that goes on", async () => {
    write("old\n");
    const { rest } = follow();
    let text = "";
    for (const line of ["1\n", "2\n", "3\n"]) {
      write(line);
      rotate();
      text += await rest();
    }
    expect(text).toBe("1\n2\n3\n");
  });

  it("has no line of a rotated file that it printed from the log file, lines that the rotation lost included", async () => {
    write("old\n");
    const { next, rest } = follow();
    write("1\n");
    expect(await next()).toBe("1\n");
    write("2\n");
    // The process writes 2 after the copy, and the follow reads it before the log file is empty
    fs.writeFileSync(`${log}.1`, "old\n1\n");
    expect(await next()).toBe("2\n");
    fs.truncateSync(log);
    write("3\n");
    expect(await rest()).toBe("3\n");
  });

  it("starts again with an emptied log file, and prints no older part a second time", async () => {
    write("old\n");
    const { rest } = follow();
    write("1\n");
    rotate();
    write("2\n");
    expect(await rest()).toBe("1\n2\n");
    // As muxad empties it to keep logs.maxSizeTotal
    fs.truncateSync(log);
    write("3 longer than before\n");
    expect(await rest()).toBe("3 longer than before\n");
  });

  it("goes on after both files are deleted, as muxa clean deletes them", async () => {
    write("old\n");
    const { rest } = follow();
    write("1\n");
    rotate();
    expect(await rest()).toBe("1\n");
    fs.rmSync(log);
    fs.rmSync(`${log}.1`);
    expect(await rest()).toBe("");
    write("2\n");
    expect(await rest()).toBe("2\n");
  });
});

describe("the limit of the rotated files that a stopped reader keeps", () => {
  it("drops the oldest, says how much of it was not printed, and goes on with the next", async () => {
    write("old\n");
    const { rotated, lost, rest } = follow(6);
    for (const text of ["1\n", "22\n", "333\n", "4444\n"]) {
      write(text);
      rotate();
      rotated.look();
    }
    // "1\n" after the printed "old\n", then "22\n" and "333\n"
    expect(lost).toEqual([2, 3, 4]);
    write("end\n");
    expect(await rest()).toBe("4444\nend\n");
  });

  it("says nothing of a file that was printed whole", async () => {
    write("old\n");
    const { rotated, lost, next, rest } = follow(1);
    write("1\n");
    expect(await next()).toBe("1\n");
    rotate();
    rotated.look();
    write("2\n");
    rotate();
    rotated.look();
    expect(lost).toEqual([]);
    expect(await rest()).toBe("2\n");
  });

  it("counts all of a file that waits while an older one is being printed", async () => {
    // Over the 64 KB of one read, so the follow stops inside the rotated file
    const long = "x".repeat(100 * 1024);
    write("old\n");
    const { rotated, lost, next } = follow(1);
    write(long);
    rotate();
    rotated.look();
    expect((await next()).length).toBeLessThan(long.length);
    // The same content, so the place in the older file is one in this file too
    for (const text of [long, "22\n"]) {
      write(text);
      rotate();
      rotated.look();
    }
    expect(lost).toEqual([long.length]);
  });
});

describe("rotationEnd", () => {
  it("waits until the rotation empties the log file", async () => {
    write("1\n");
    fs.copyFileSync(log, `${log}.1`);
    let ended = false;
    const end = rotationEnd(log).then(() => {
      ended = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(ended).toBe(false);
    fs.truncateSync(log);
    await end;
  });

  it("waits no longer than a rotation takes when a new run repeats the lines of the older part", async () => {
    write("1\n");
    fs.copyFileSync(log, `${log}.1`);
    await rotationEnd(log);
    expect(fs.readFileSync(log, "utf8")).toBe("1\n");
  });
});
