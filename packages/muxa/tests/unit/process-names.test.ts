import { afterEach, describe, expect, it } from "vitest";
import { MAX_FILE_NAME_LENGTH } from "@/folder-layout";
import { findProcess, nameProcesses, possibleLogFiles } from "@/process-names";

const named = (...typed: string[]) => nameProcesses(typed.map((name) => ({ typed: name })));
const listed = (...typed: string[]) =>
  named(...typed).map(({ typed: name, taskPath }) => ({ name, taskPath }));

describe("nameProcesses", () => {
  const platform = process.platform;
  const onPlatform = (value: NodeJS.Platform) =>
    Object.defineProperty(process, "platform", { value, configurable: true });

  afterEach(() => onPlatform(platform));

  it("names each process after the name as typed", () => {
    expect(named("api", "npm run dev")).toEqual([
      { typed: "api", tabName: "api", logFile: "api.log", taskPath: "api" },
      {
        typed: "npm run dev",
        tabName: "npm run dev",
        logFile: "npm_run_dev.log",
        taskPath: "npm_run_dev",
      },
    ]);
  });

  it("keeps the fields of each process it gets", () => {
    expect(nameProcesses([{ typed: "api", command: "bun dev" }])).toEqual([
      { typed: "api", command: "bun dev", tabName: "api", logFile: "api.log", taskPath: "api" },
    ]);
  });

  it("numbers the file of a second process with one name, as dekit does", () => {
    expect(named("web", "web")).toEqual([
      { typed: "web", tabName: "web", logFile: "web.log", taskPath: "web" },
      { typed: "web", tabName: "web", logFile: "web__2_.log", taskPath: "web__2_" },
    ]);
  });

  it("adds a suffix to a name that would give the log file of another (ADR 0007)", () => {
    expect(named(".web", "web")).toEqual([
      { typed: ".web", tabName: ".web-oyv", logFile: "web-oyv.log", taskPath: "web-oyv" },
      { typed: "web", tabName: "web", logFile: "web.log", taskPath: "web" },
    ]);
  });

  it("cuts a long name to a length a log file name can hold", () => {
    const [process] = named("x".repeat(MAX_FILE_NAME_LENGTH + 50));

    expect(process?.tabName).toBe("x".repeat(MAX_FILE_NAME_LENGTH));
    expect(process?.logFile).toBe(`${"x".repeat(MAX_FILE_NAME_LENGTH)}.log`);
  });

  it("adds a suffix to a name that differs only in case on macOS", () => {
    onPlatform("darwin");
    expect(named("Web", "web").map(({ tabName }) => tabName)).toEqual(["Web", "web-xia"]);

    onPlatform("linux");
    expect(named("Web", "web").map(({ tabName }) => tabName)).toEqual(["Web", "web"]);
  });
});

describe("findProcess", () => {
  it("finds a process by its name as typed", () => {
    expect(findProcess(listed("api", "web"), "web")).toEqual({ name: "web", taskPath: "web" });
  });

  it("finds a process with no name by its command", () => {
    expect(findProcess(listed("npm run dev"), "npm run dev")).toEqual({
      name: "npm run dev",
      taskPath: "npm_run_dev",
    });
  });

  it("finds a process by a tab name an earlier muxa gave it", () => {
    const processes = listed("a && b", "c,d");

    expect(findProcess(processes, "sh -c 'a && b'")?.name).toBe("a && b");
    expect(findProcess(processes, "c d")?.name).toBe("c,d");
  });

  it("finds a process by its tab name with a suffix", () => {
    expect(findProcess(listed(".web", "web"), ".web-oyv")).toEqual({
      name: ".web",
      taskPath: "web-oyv",
    });
  });

  it("finds a second process with one name by the number dekit adds", () => {
    expect(findProcess(listed("web", "web"), "web (2)")).toEqual({
      name: "web",
      taskPath: "web__2_",
    });
  });

  it("stops on a name that two processes have", () => {
    expect(() => findProcess(listed("web", "web"), "web")).toThrow(
      "2 processes are named 'web'. Start each with its own name.",
    );
  });

  it("finds nothing for a name no process has", () => {
    expect(findProcess(listed("api"), "web")).toBeUndefined();
  });
});

describe("possibleLogFiles", () => {
  it("gives the log file with a suffix before the one without", () => {
    expect(possibleLogFiles(".web")).toEqual(["web-oyv.log", "web.log"]);
  });
});
