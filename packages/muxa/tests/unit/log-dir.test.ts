import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as path from "node:path";
import {
  createPackageJson,
  createTempDir,
  deleteCreatedDirs,
} from "@tests/helpers/fixture-helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type DirLayout, dirLayout, readLogDirList } from "@/dir-layout";
import {
  findLogFile,
  logFilesToClean,
  logLimitsCheck,
  openStartLogFiles,
  readCurrentRun,
  startRun,
  unwrittenStartLogFiles,
} from "@/log-dir";

const KB = 1024;
const START_LINE = /=== muxa started [\d-]+ [\d:]+[+-]\d\d:\d\d ===\n/g;
const NO_LIMIT = Number.MAX_SAFE_INTEGER;

let layout: DirLayout;
let dir: string;

beforeEach(() => {
  const cwd = createTempDir("muxa-log-dir");
  createPackageJson(cwd, ".", "app");
  layout = dirLayout(cwd);
  dir = layout.logDir;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  syncBuiltinESMExports();
  deleteCreatedDirs();
});

const file = (name: string) => path.join(dir, name);
const read = (name: string) => fs.readFileSync(file(name), "latin1");
const size = (name: string) => fs.statSync(file(name), { throwIfNoEntry: false })?.size;
/** A start of these processes: a name whose task path is the name itself, or the name and its task path */
const start = (...processes: (string | [typed: string, taskPath: string])[]) =>
  startRun(
    layout,
    processes.map((p) =>
      typeof p === "string" ? { typed: p, taskPath: p } : { typed: p[0], taskPath: p[1] },
    ),
  );

/** Writes as dekit does: the file stays open in append mode, so a write after a Rotation lands at the start of the emptied file */
function writer(name: string) {
  const fd = fs.openSync(file(name), "a");
  return {
    write: (text: string) => fs.writeSync(fd, text),
    close: () => fs.closeSync(fd),
  };
}

/** A file of this size, with no content on the disk; `age` orders files by their last change */
function writeLog(name: string, bytes: number, age = 0, inDir = dir) {
  const target = path.join(inDir, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, "");
  fs.truncateSync(target, bytes);
  const changed = Date.now() / 1000 - 60 * age;
  fs.utimesSync(target, changed, changed);
}

const check = (
  logFiles: string[],
  limits: { maxSizePerProcess?: number; maxSizeTotal?: number },
  logDir = dir,
) =>
  logLimitsCheck(
    logDir,
    logFiles.map((name) => path.join(logDir, name)),
    { maxSizePerProcess: NO_LIMIT, maxSizeTotal: NO_LIMIT, ...limits },
  )();

async function currentRun(name: string): Promise<string> {
  const run = await readCurrentRun(file(name));
  return [...run.output()].map((bytes) => bytes.toString("latin1")).join("");
}

describe("startRun", () => {
  it("writes a start line in each log file, and processes.json with each name and log file", () => {
    const files = start(["backend:dev", "backend_dev"], ["echo hi,; echo", "echo_hi___echo"]);

    expect(files).toEqual([file("backend_dev.log"), file("echo_hi___echo.log")]);
    expect(read("backend_dev.log")).toMatch(/^=== muxa started .* ===\n$/);
    expect(JSON.parse(read("processes.json"))).toEqual([
      { name: "backend:dev", file: "backend_dev.log" },
      { name: "echo hi,; echo", file: "echo_hi___echo.log" },
    ]);
  });

  it("keeps the output of every run, each after its own start line", () => {
    for (const word of ["first", "second"]) {
      start("api");
      const api = writer("api.log");
      api.write(`${word}-run\r\n`);
      api.close();
    }
    expect(read("api.log").split(START_LINE)).toEqual(["", "first-run\r\n", "second-run\r\n"]);
  });

  it("keeps an earlier run's last line when it has no line end", () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file("api.log"), "killed mid-line");
    start("api");
    expect(read("api.log").replace(START_LINE, "start\n")).toBe("killed mid-line\nstart\n");
  });

  it.each([
    ["Asia/Kathmandu", "+05:45"],
    ["Pacific/Marquesas", "-09:30"],
    ["UTC", "+00:00"],
  ])("writes a start line with the local time and its time zone in %s", (zone, offset) => {
    vi.stubEnv("TZ", zone);
    const before = Math.floor(Date.now() / 1000) * 1000;
    start("api");
    const line = /^=== muxa started (\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(\S+) ===\n/.exec(
      read("api.log"),
    );
    expect(line?.[3]).toBe(offset);
    const startedAt = Date.parse(`${line?.[1]}T${line?.[2]}${offset}`);
    expect(startedAt).toBeGreaterThanOrEqual(before);
    expect(startedAt).toBeLessThanOrEqual(Date.now());
  });

  it("keeps the processes of earlier runs in processes.json while their log files exist and no later process takes them", () => {
    start(["a b", "a_b"], "web", "gone");
    fs.rmSync(file("gone.log"));
    start("api", [".web", "web"]);
    expect(JSON.parse(read("processes.json"))).toEqual([
      { name: "api", file: "api.log" },
      { name: ".web", file: "web.log" },
      { name: "a b", file: "a_b.log" },
    ]);

    start(["a/b", "a_b"]);
    expect(JSON.parse(read("processes.json"))).toEqual([
      { name: "a/b", file: "a_b.log" },
      { name: "api", file: "api.log" },
      { name: ".web", file: "web.log" },
    ]);
  });
});

describe("openStartLogFiles", () => {
  let lines: string[];
  const output = {
    log: (line: string) => lines.push(`log: ${line}`),
    error: (line: string) => lines.push(`error: ${line}`),
  };
  const limits = { maxSizePerProcess: 2 * KB, maxSizeTotal: 4 * KB };
  const started = [{ typed: "web", taskPath: "web" }];
  const open = () => openStartLogFiles(layout, started, limits, output);

  beforeEach(() => {
    lines = [];
    vi.stubEnv("XDG_STATE_HOME", createTempDir("muxa-state"));
  });

  it("writes the start lines and adds the Log directory to the log directory list", () => {
    const logFiles = open();

    expect(read("web.log")).toMatch(/^=== muxa started .* ===\n$/);
    expect(JSON.parse(read("processes.json"))).toEqual([{ name: "web", file: "web.log" }]);
    expect(readLogDirList()).toEqual([dir]);
    expect(logFiles?.logFileOf("web")).toBe(file("web.log"));
    expect(logFiles?.muxadConfig).toEqual({ logDir: dir, logFiles: [file("web.log")], limits });
    expect(lines).toEqual([]);
  });

  it("keeps the log files when the log directory list cannot take the Log directory", () => {
    fs.writeFileSync(path.join(process.env.XDG_STATE_HOME ?? "", "muxa"), "");

    const logFiles = open();

    expect(logFiles?.logFileOf("web")).toBe(file("web.log"));
    expect(read("web.log")).toMatch(/^=== muxa started .* ===\n$/);
    expect(lines).toEqual([]);
  });

  it("warns and gives no log files when the Log directory cannot take them", () => {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.writeFileSync(dir, "");

    expect(open()).toBeUndefined();
    expect(lines).toEqual([
      expect.stringMatching(/^error: Warning: muxa cannot write log files in \.muxa\/logs: /u),
    ]);
    expect(readLogDirList()).toEqual([]);
  });

  it("in test mode, writes nothing and still names the log file of each process", () => {
    const logFiles = unwrittenStartLogFiles(layout, started, limits);

    expect(fs.existsSync(dir)).toBe(false);
    expect(readLogDirList()).toEqual([]);
    expect(logFiles?.logFileOf("web")).toBe(file("web.log"));
    expect(lines).toEqual([]);
  });
});

describe("findLogFile", () => {
  it("finds the log file of a process of an earlier run by its name as typed", () => {
    start("web");
    start("api");
    expect(findLogFile(layout, "web")).toBe(file("web.log"));
  });

  it("finds the log file of a process with no name by its command", () => {
    start(["echo a; echo b", "echo_a__echo_b"]);
    expect(findLogFile(layout, "echo a; echo b")).toBe(file("echo_a__echo_b.log"));
  });

  it("finds the log file of a duplicate name by the number from the process list", () => {
    start(["echo same", "echo_same"], ["echo same", "echo_same__2_"]);
    expect(() => findLogFile(layout, "echo same")).toThrow(
      "2 processes are named 'echo same'. Start each with its own name.",
    );
    expect(findLogFile(layout, "echo same (2)")).toBe(file("echo_same__2_.log"));
  });

  it("finds a log file that processes.json does not list, from the names muxa gives", () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file("backend_dev.log"), "");
    fs.writeFileSync(file("sh_-c__a____b_.log.1"), "");
    expect(findLogFile(layout, "backend:dev")).toBe(file("backend_dev.log"));
    expect(findLogFile(layout, "a && b")).toBe(file("sh_-c__a____b_.log"));
  });

  it("lists the processes of the log files when it finds none for the name", () => {
    start("web");
    fs.writeFileSync(file("api.log"), "");
    expect(() => findLogFile(layout, "wbe")).toThrow(
      "No log file for 'wbe' in .muxa/logs\nAvailable processes: web, api",
    );
  });

  it("says when the directory has no log files", () => {
    expect(() => findLogFile(layout, "web")).toThrow(
      "No log files in .muxa/logs. muxa writes them when it starts processes.",
    );
  });
});

describe("a Rotation", () => {
  it("moves the log file to .log.1 at half of maxSizePerProcess, and the current run joins both", async () => {
    start("web");
    const web = writer("web.log");
    web.write("1\r\n".repeat(30));
    check(["web.log"], { maxSizePerProcess: 400 });
    expect(size("web.log.1")).toBeUndefined();

    web.write("2\r\n".repeat(25));
    check(["web.log"], { maxSizePerProcess: 400 });
    expect(size("web.log")).toBe(0);
    web.write("after\r\n");
    web.close();

    expect(read("web.log")).toBe("after\r\n");
    expect((await currentRun("web.log")).replace(START_LINE, "start\n")).toBe(
      `start\n${"1\r\n".repeat(30)}${"2\r\n".repeat(25)}after\r\n`,
    );
  });

  it("replaces an earlier .log.1", () => {
    writeLog("web.log.1", 10);
    fs.writeFileSync(file("web.log"), "x".repeat(100));
    check(["web.log"], { maxSizePerProcess: 200 });
    expect(read("web.log.1")).toBe("x".repeat(100));
  });

  it("comes at half of maxSizeTotal when that is the smaller limit", () => {
    writeLog("web.log", 100 * KB);
    check(["web.log"], { maxSizePerProcess: 1000 * KB, maxSizeTotal: 200 * KB });
    expect(size("web.log.1")).toBe(100 * KB);
  });

  it("that fails leaves the log file whole and throws", () => {
    fs.mkdirSync(file("web.log.1"), { recursive: true });
    fs.writeFileSync(file("web.log"), "x".repeat(150));
    expect(() => check(["web.log"], { maxSizePerProcess: 200 })).toThrow();
    expect(read("web.log")).toBe("x".repeat(150));
  });

  it("that cannot write its copy leaves the log file whole and throws", () => {
    writeLog("web.log", 150);
    fs.chmodSync(dir, 0o555);
    try {
      expect(() => check(["web.log"], { maxSizePerProcess: 200 })).toThrow(/EACCES/);
    } finally {
      fs.chmodSync(dir, 0o755);
    }
    expect(size("web.log")).toBe(150);
  });

  it("that fails after its copy leaves the log file whole, and no copy", () => {
    writeLog("web.log", 150);
    vi.spyOn(fs, "renameSync").mockImplementation(() => {
      throw new Error("EIO");
    });
    syncBuiltinESMExports();
    expect(() => check(["web.log"], { maxSizePerProcess: 200 })).toThrow("EIO");
    expect(size("web.log")).toBe(150);
    expect(size("web.log.1.tmp")).toBeUndefined();
  });

  it("brings no error when the Log directory is gone", () => {
    expect(() => check(["web.log"], { maxSizePerProcess: 200 })).not.toThrow();
  });
});

describe("the total size of the log files", () => {
  // In KB, with the age that orders the logs of processes the run does not start
  const before = {
    "gone.log.1": [10, 3],
    "past.log": [30, 2],
    "gone.log": [20, 1],
    "web.log.1": [50, 0],
    "web.log": [40, 0],
    "api.log.1": [60, 0],
    "api.log": [15, 0],
  } as const;

  it.each([
    [226, []],
    [220, ["gone.log.1"]],
    [200, ["gone.log.1", "past.log"]],
    [180, ["gone.log.1", "past.log", "gone.log"]],
    [150, ["gone.log.1", "past.log", "gone.log", "web.log.1"]],
    [100, ["gone.log.1", "past.log", "gone.log", "web.log.1", "api.log.1"]],
  ])("stays under %s KB by freeing %p", (maxSizeTotal, freed) => {
    for (const [name, [kilobytes, age]] of Object.entries(before)) {
      writeLog(name, kilobytes * KB, age);
    }
    check(["web.log", "api.log"], { maxSizeTotal: maxSizeTotal * KB });
    expect(Object.keys(before).filter((name) => !size(name))).toEqual(freed);
    expect(
      fs
        .readdirSync(dir)
        .filter((name) => name.endsWith(".1"))
        .sort(),
    ).toEqual(["api.log.1", "gone.log.1", "web.log.1"].filter((name) => !freed.includes(name)));
  });

  it("empties the largest current log when only current logs are left", () => {
    writeLog("a.log", 20 * KB);
    writeLog("b.log", 22 * KB);
    writeLog("c.log", 20 * KB);
    check(["a.log", "b.log", "c.log"], { maxSizeTotal: 50 * KB });
    expect([size("a.log"), size("b.log"), size("c.log")]).toEqual([20 * KB, 0, 20 * KB]);
  });

  it("frees the .log.1 files of the processes the runner writes before their log files", () => {
    writeLog("other.log", 40 * KB);
    writeLog("web.log", 20 * KB);
    writeLog("web.log.1", 45 * KB);
    check(["web.log", "other.log"], { maxSizeTotal: 100 * KB });
    expect([size("other.log"), size("web.log"), size("web.log.1")]).toEqual([
      40 * KB,
      20 * KB,
      undefined,
    ]);
  });

  it("counts only log files, and follows no link", () => {
    const outside = createTempDir("muxa-outside");
    writeLog("notes.txt", 200 * KB);
    writeLog("mine.log", 200 * KB, 0, outside);
    fs.symlinkSync(path.join(outside, "mine.log"), file("link.log"));
    writeLog("old.log", 50 * KB, 1);
    check(["web.log", "link.log"], { maxSizeTotal: 100 * KB });
    expect([size("old.log"), size("notes.txt")]).toEqual([50 * KB, 200 * KB]);
    expect(fs.statSync(path.join(outside, "mine.log")).size).toBe(200 * KB);
  });

  it("frees a copy that a killed muxa left", () => {
    writeLog("old.log.1.tmp", 60 * KB, 1);
    writeLog("web.log", 49 * KB);
    check(["web.log"], { maxSizeTotal: 100 * KB });
    expect(fs.existsSync(file("old.log.1.tmp"))).toBe(false);
  });

  it("is shared by every home Log directory, and frees only as much as needed beside a file and a directory that muxa cannot change", () => {
    const logs = path.join(createTempDir("muxa-state"), "logs");
    const work = path.join(logs, "work");
    const other = path.join(logs, "another_dir");
    const locked = path.join(logs, "locked_dir");
    writeLog("locked.log", 200 * KB, 3, other);
    writeLog("old.log", 60 * KB, 2, other);
    writeLog("past.log", 60 * KB, 1, other);
    writeLog("web.log", 200 * KB, 4, locked);
    fs.mkdirSync(work);
    fs.chmodSync(path.join(other, "locked.log"), 0o444);
    fs.chmodSync(locked, 0o000);
    try {
      expect(() => check(["web.log"], { maxSizeTotal: 100 * KB }, work)).toThrow(/EACCES/);
    } finally {
      fs.chmodSync(locked, 0o755);
    }
    expect(fs.statSync(path.join(other, "old.log")).size).toBe(0);
    expect(fs.statSync(path.join(other, "past.log")).size).toBe(60 * KB);
  });

  it.skipIf(process.platform !== "darwin")(
    "counts the files of a process whose name differs in case as its own",
    () => {
      writeLog("Web.log", 60 * KB);
      writeLog("web.log.1", 70 * KB);
      writeLog("api.log", 5 * KB);
      writeLog("api.log.1", 80 * KB);
      check(["web.log", "api.log"], { maxSizeTotal: 200 * KB });
      expect([size("web.log.1"), size("api.log.1")]).toEqual([undefined, 80 * KB]);
    },
  );
});

/** Run `rotate` when muxa next opens `target`, between two of its own steps */
function beforeNextOpen(target: string, rotate: () => void) {
  const openSync = fs.openSync;
  let armed = true;
  vi.spyOn(fs, "openSync").mockImplementation((...args: Parameters<typeof openSync>) => {
    if (armed && args[0] === target) {
      armed = false;
      rotate();
    }
    return openSync(...args);
  });
  // `import * as fs` in muxa's modules reads the patched function only after this
  syncBuiltinESMExports();
}

describe("readCurrentRun", () => {
  it("begins at the last start line of a long log file", async () => {
    start("web");
    const web = writer("web.log");
    web.write("old\n".repeat(50_000));
    start("web");
    web.write("new\n");
    web.close();
    expect((await currentRun("web.log")).replace(START_LINE, "start\n")).toBe("start\nnew\n");
  });

  it("stops on a log file that muxa may not read", async () => {
    start("web");
    fs.chmodSync(file("web.log"), 0o000);
    await expect(readCurrentRun(file("web.log"))).rejects.toThrow(/EACCES/);
  });

  it.each([[[]], [["older\n"]]])(
    "reads the files again when a Rotation comes while it opens them, beside the older part %j",
    async (older) => {
      start("web");
      for (const text of older) fs.writeFileSync(file("web.log.1"), text);
      const web = writer("web.log");
      web.write("1\n");
      beforeNextOpen(file("web.log"), () => {
        check(["web.log"], { maxSizePerProcess: 2 });
        web.write("2\n");
        web.close();
      });
      expect((await currentRun("web.log")).replace(START_LINE, "start\n")).toBe("start\n1\n2\n");
    },
  );

  describe("with no room for a copy of the log file", () => {
    beforeEach(() => {
      start("web");
      vi.spyOn(fs, "appendFileSync").mockImplementation(() => {
        throw new Error("ENOSPC");
      });
      syncBuiltinESMExports();
    });

    it("reads the log file itself", async () => {
      expect((await currentRun("web.log")).replace(START_LINE, "start\n")).toBe("start\n");
    });

    it("ends where a Rotation empties the log file meanwhile", async () => {
      const run = await readCurrentRun(file("web.log"));
      fs.truncateSync(file("web.log"));
      expect([...run.output()]).toEqual([]);
    });
  });
  it("says the run is empty when muxa emptied the log file to keep it under maxSizeTotal", async () => {
    start("web");
    expect((await readCurrentRun(file("web.log"))).empty).toBe(false);
    fs.truncateSync(file("web.log"));
    expect((await readCurrentRun(file("web.log"))).empty).toBe(true);
  });

  it("follows each line once when a Rotation comes between a look for a .log.1 file and a read", async () => {
    start("web");
    const web = writer("web.log");
    web.write("1\n");
    const run = await readCurrentRun(file("web.log"), {
      maxSize: Infinity,
      onLost: () => expect.unreachable(),
    });
    let text = [...run.output()].join("").replace(START_LINE, "start\n");
    expect(text).toBe("start\n1\n");
    const output = run.newOutput as AsyncGenerator<Buffer>;
    try {
      beforeNextOpen(file("web.log"), () => {
        web.write("2\n");
        check(["web.log"], { maxSizePerProcess: 2 });
        web.write("3\n");
      });
      // An empty buffer comes after each look that finds nothing new
      for (let looks = 0; !text.includes("3\n") && looks < 20; looks++)
        text += (await output.next()).value?.toString() ?? "";
    } finally {
      await output.return(undefined);
      web.close();
    }
    expect(text).toBe("start\n1\n2\n3\n");
  });
});

describe("logFilesToClean", () => {
  it("deletes the log files, their older parts and copies, and keeps other files", () => {
    for (const name of ["web.log", "web.log.1", "web.log.1.tmp", "processes.json"]) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file(name), "abc");
    }
    const clean = logFilesToClean(dir, false);
    expect([clean.fileCount, clean.size]).toEqual([3, 9]);
    clean.delete();
    expect(fs.readdirSync(dir)).toEqual(["processes.json"]);
  });

  it("empties the log files that dekit writes, and keeps the copy that muxad rotates", () => {
    for (const name of ["web.log", "web.log.1", "web.log.1.tmp"]) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file(name), "abc");
    }
    const clean = logFilesToClean(dir, true);
    expect(clean.fileCount).toBe(2);
    clean.delete();
    expect(fs.readdirSync(dir).sort()).toEqual(["web.log", "web.log.1.tmp"]);
    expect(size("web.log")).toBe(0);
  });
});
