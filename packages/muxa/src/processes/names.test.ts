import { afterEach, describe, expect, it } from "vitest";
import { MAX_FILE_NAME_LENGTH } from "@/dir-layout";
import { duplicateNames, findProcess, nameProcesses, possibleTaskPaths } from "./names";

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
      { typed: "api", tabName: "api", taskPath: "api" },
      {
        typed: "npm run dev",
        tabName: "npm run dev",
        taskPath: "npm_run_dev",
      },
    ]);
  });

  it("names the file of a process with an empty name `task`, as dekit does", () => {
    expect(named("")).toEqual([{ typed: "", tabName: "", taskPath: "task" }]);
  });

  it("keeps the fields of each process it gets", () => {
    expect(nameProcesses([{ typed: "api", command: "bun dev" }])).toEqual([
      { typed: "api", command: "bun dev", tabName: "api", taskPath: "api" },
    ]);
  });

  it("keeps the task path of each running process for its name as typed, also of two that share a log file", () => {
    onPlatform("darwin");
    const running = [
      { name: "Web", taskPath: "Web" },
      { name: "web", taskPath: "web" },
    ];
    const [web, Web] = nameProcesses([{ typed: "web" }, { typed: "Web" }], running);
    expect(Web?.taskPath).toBe("Web");
    expect(web?.taskPath).toBe("web");
  });

  it("numbers the file of a second process with one name, as dekit does", () => {
    expect(named("web", "web")).toEqual([
      { typed: "web", tabName: "web", taskPath: "web" },
      { typed: "web", tabName: "web", taskPath: "web__2_" },
    ]);
  });

  it("adds a suffix to a name that would give the log file of another (ADR 0007)", () => {
    expect(named(".web", "web")).toEqual([
      { typed: ".web", tabName: ".web-oyv", taskPath: "web-oyv" },
      { typed: "web", tabName: "web", taskPath: "web" },
    ]);
  });

  it("cuts a long name to a length a log file name can hold", () => {
    const [process] = named("x".repeat(MAX_FILE_NAME_LENGTH + 50));

    expect(process?.tabName).toBe("x".repeat(MAX_FILE_NAME_LENGTH));
    expect(process?.taskPath).toBe("x".repeat(MAX_FILE_NAME_LENGTH));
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

describe("possibleTaskPaths", () => {
  it("gives the task path with a suffix before the one without", () => {
    expect(possibleTaskPaths(".web")).toEqual(["web-oyv", "web"]);
  });
});

describe("duplicateNames", () => {
  it("gives each name that comes more than once, once, in the order of its second time", () => {
    expect(duplicateNames(["api", "web", "db", "web", "api", "web"])).toEqual(["web", "api"]);
  });

  it("gives none for names that differ", () => {
    expect(duplicateNames(["api", "web"])).toEqual([]);
  });
});
